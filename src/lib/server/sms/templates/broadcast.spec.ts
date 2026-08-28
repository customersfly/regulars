import { describe, expect, it } from 'vitest';
import { segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import { broadcastSms, smsBodyBudget } from './broadcast';

const PROD = 'https://customersfly.com';
// A preview host is ~35 septets longer, which is exactly the gap that makes a
// message fit in CI and cost two segments in production, or the reverse.
const PREVIEW = 'https://pr-142-customersfly-com.pages.dev';

const base = {
  restaurantName: 'Testaurant',
  body: 'Half price wings tonight.',
  offer: { promoCode: 'WINGS50', url: `${PROD}/go/${'a'.repeat(32)}` }
};

describe('broadcastSms', () => {
  it('fits one segment, because every extra one is billed', () => {
    expect(segments(broadcastSms(base).body)).toBe(1);
  });

  it('leads with the restaurant name, which is the only sender identification', () => {
    // One toll-free number sends for every restaurant, so nothing else in the
    // message tells the guest who it is from.
    expect(broadcastSms(base).body.startsWith('Testaurant:')).toBe(true);
  });

  it('always carries the STOP notice', () => {
    expect(broadcastSms(base).body).toContain(STOP_NOTICE);
    expect(broadcastSms({ ...base, offer: undefined }).body).toContain(STOP_NOTICE);
  });

  it('carries the code and the link on an offer drop', () => {
    const { body } = broadcastSms(base);
    expect(body).toContain('Code: WINGS50');
    expect(body).toContain(base.offer.url);
  });

  it('carries the link alone when the offer has no promo code', () => {
    const { body } = broadcastSms({ ...base, offer: { ...base.offer, promoCode: null } });
    expect(body).not.toContain('Code:');
    expect(body).toContain(base.offer.url);
  });

  it('carries neither on an announcement, and spends the room on the message', () => {
    const { body } = broadcastSms({ ...base, offer: undefined });
    expect(body).not.toContain('Code:');
    expect(body).toBe('Testaurant: Half price wings tonight. Reply STOP to opt out');
  });

  it('folds the punctuation an owner types, so one message stays one message', () => {
    const { body } = broadcastSms({
      ...base,
      body: '“Half price” wings — tonight only… 🍗'
    });
    expect(segments(body)).toBe(1);
    expect(body).toContain('"Half price" wings - tonight only...');
  });

  it('clamps a body that outgrew its budget rather than paying for a second segment', () => {
    // Reachable only if the budget moved under a saved draft — the composer
    // refuses anything longer. A cut message beats a doubled bill.
    const { body } = broadcastSms({ ...base, body: 'x'.repeat(400) });
    expect(segments(body)).toBe(1);
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
  });
});

describe('smsBodyBudget', () => {
  /** The composer's promise, checked against the send's own arithmetic. */
  function fillsExactly(opts: {
    origin: string;
    hasOffer: boolean;
    restaurantName: string;
    promoCode?: string | null;
  }) {
    const budget = smsBodyBudget(opts);
    const body = 'x'.repeat(budget);
    return broadcastSms({
      restaurantName: opts.restaurantName,
      body,
      offer: opts.hasOffer
        ? { promoCode: opts.promoCode ?? null, url: `${opts.origin}/go/${'a'.repeat(32)}` }
        : undefined
    }).body;
  }

  it('promises exactly the room the send has, for an announcement', () => {
    const body = fillsExactly({ origin: PROD, hasOffer: false, restaurantName: 'Testaurant' });
    expect(septets(body)).toBe(SMS_LIMIT);
    expect(segments(body)).toBe(1);
  });

  it('promises exactly the room the send has, for an offer drop with a code', () => {
    const body = fillsExactly({
      origin: PROD,
      hasOffer: true,
      restaurantName: 'Testaurant',
      promoCode: 'WINGS50'
    });
    expect(septets(body)).toBe(SMS_LIMIT);
    expect(segments(body)).toBe(1);
  });

  it('promises exactly the room the send has, for a code-less offer drop', () => {
    const body = fillsExactly({
      origin: PROD,
      hasOffer: true,
      restaurantName: 'Testaurant',
      promoCode: null
    });
    expect(septets(body)).toBe(SMS_LIMIT);
    expect(segments(body)).toBe(1);
  });

  it('gives less room on a preview deployment, where the link is longer', () => {
    const prod = smsBodyBudget({ restaurantName: 'Testaurant', origin: PROD, hasOffer: true });
    const preview = smsBodyBudget({
      restaurantName: 'Testaurant',
      origin: PREVIEW,
      hasOffer: true
    });
    expect(preview).toBeLessThan(prod);
    // ...and the preview's own promise still holds exactly.
    const body = fillsExactly({ origin: PREVIEW, hasOffer: true, restaurantName: 'Testaurant' });
    expect(septets(body)).toBe(SMS_LIMIT);
  });

  it('gives less room to a restaurant with a longer name', () => {
    const short = smsBodyBudget({ restaurantName: 'Ada', origin: PROD, hasOffer: false });
    const long = smsBodyBudget({
      restaurantName: 'The Extraordinarily Long Restaurant',
      origin: PROD,
      hasOffer: false
    });
    expect(long).toBeLessThan(short);
    // The brand is clamped at 24, so the promise holds for the clamped form.
    const body = fillsExactly({
      origin: PROD,
      hasOffer: false,
      restaurantName: 'The Extraordinarily Long Restaurant'
    });
    expect(septets(body)).toBe(SMS_LIMIT);
  });

  it('gives less room to a longer promo code, which the tail carries', () => {
    // The budget is per *template*: two templates whose codes differ in length
    // give the owner different room, and the composer re-derives on selection.
    const short = smsBodyBudget({
      restaurantName: 'Testaurant',
      promoCode: 'AB',
      origin: PROD,
      hasOffer: true
    });
    const long = smsBodyBudget({
      restaurantName: 'Testaurant',
      promoCode: 'ABCDE',
      origin: PROD,
      hasOffer: true
    });
    expect(long).toBe(short - 3);

    // No code at all also drops the "Code: " label from the tail.
    const none = smsBodyBudget({
      restaurantName: 'Testaurant',
      promoCode: null,
      origin: PROD,
      hasOffer: true
    });
    expect(none).toBeGreaterThan(short);
  });
});
