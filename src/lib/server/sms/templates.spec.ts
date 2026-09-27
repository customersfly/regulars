import { describe, expect, it } from 'vitest';
import { segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import { LONG_NAME, LONG_OFFER, PREVIEW_ORIGIN } from '../../../tests/support/sms-fixtures';
import {
  birthdaySms,
  broadcastSms,
  referralInviteSms,
  referralRewardSms,
  reminderSms,
  reviewRequestSms,
  smsBodyBudget,
  welcomeOfferSms
} from './templates';

/**
 * Every guest text against its budget: one GSM-7 segment, the restaurant's name
 * first and the STOP notice, with what gives way under a long name, a long
 * offer and a longer origin. `messages.spec.ts` covers which links each
 * message carries.
 */

const PROD = 'https://customersfly.com';
const TOKEN = 'a'.repeat(32);
const offerAt = (origin: string) => `${origin}/go/${TOKEN}`;
const EM_DASH = '—';

/** Always true of a text, whatever gave way. */
function isOneSegment(body: string, ...kept: string[]) {
  expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
  expect(segments(body)).toBe(1);
  expect(body).toContain(STOP_NOTICE);
  for (const part of kept) expect(body).toContain(part);
}

describe('welcomeOfferSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    offerDescription: 'A free starter on your next visit',
    promoCode: 'BOGOPIZZA',
    offerUrl: offerAt(PROD)
  };

  it('carries the offer, its code and its link, leading with the restaurant as a VIP list', () => {
    const { body } = welcomeOfferSms(base);
    isOneSegment(body, 'Code: BOGOPIZZA', base.offerUrl);
    expect(body.startsWith('Testaurant VIP: A free starter on your next visit.')).toBe(true);
  });

  it('carries the link alone when the gift has no promo code', () => {
    const { body } = welcomeOfferSms({ ...base, promoCode: null });
    isOneSegment(body, base.offerUrl);
    expect(body).not.toContain('Code:');
  });

  it('gives up "VIP", then the description, never the code, the link or STOP', () => {
    const { body } = welcomeOfferSms({
      ...base,
      restaurantName: LONG_NAME,
      offerDescription: LONG_OFFER,
      offerUrl: offerAt(PREVIEW_ORIGIN)
    });
    isOneSegment(body, 'Code: BOGOPIZZA', offerAt(PREVIEW_ORIGIN));
  });

  it('emits only GSM-7, so one message stays one message', () => {
    // One character outside it switches the whole text to UCS-2 and halves the budget.
    const { body } = welcomeOfferSms({
      ...base,
      restaurantName: 'Café Zoë — “Tiramisù”',
      offerDescription: 'A free tiramisù — on us!'
    });
    isOneSegment(body);
  });
});

describe('reminderSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    offerDescription: 'A free starter on your next visit',
    promoCode: 'BOGOPIZZA',
    offerUrl: offerAt(PROD)
  };

  it('says the gift is still waiting, with the offer, its code and link', () => {
    const { body } = reminderSms(base);
    isOneSegment(body, 'Your gift is still waiting.', 'free starter', 'Code: BOGOPIZZA');
  });

  it('gives up the description first on a longer origin', () => {
    const { body } = reminderSms({ ...base, restaurantName: LONG_NAME });
    isOneSegment(body, 'still waiting', 'Code: BOGOPIZZA', base.offerUrl);
    expect(body).not.toContain('free starter');
  });

  it('gives up the nudge itself before it pays for a second segment', () => {
    const { body } = reminderSms({
      ...base,
      restaurantName: LONG_NAME,
      promoCode: 'LONGWEEKEND-2026',
      offerUrl: offerAt(PREVIEW_ORIGIN)
    });
    isOneSegment(body, offerAt(PREVIEW_ORIGIN), 'Code: LONGWEEKEND-2026');
    expect(body).not.toContain('still waiting');
  });
});

describe('birthdaySms', () => {
  const base = {
    restaurantName: 'Testaurant',
    name: 'Nadia Rahman',
    offerDescription: 'A free dessert to celebrate your birthday',
    promoCode: 'BDAYTREAT',
    offerUrl: offerAt(PROD)
  };

  it('greets the guest by first name, with the treat, its code and link', () => {
    isOneSegment(birthdaySms(base).body, 'Happy birthday, Nadia!', 'Code: BDAYTREAT');
  });

  it('gives up the name before it gives up a segment', () => {
    const { body } = birthdaySms({
      ...base,
      name: 'Maximilianoooooo',
      offerUrl: offerAt(PREVIEW_ORIGIN)
    });
    isOneSegment(body, 'Happy birthday!', 'Code: BDAYTREAT', offerAt(PREVIEW_ORIGIN));
    expect(body).not.toContain('Maximiliano');

    const longest = { restaurantName: LONG_NAME, promoCode: 'LONGWEEKEND-2026' };
    isOneSegment(birthdaySms({ ...base, ...longest }).body, 'Code: LONGWEEKEND-2026');
  });

  it('emits only GSM-7', () => {
    const { body } = birthdaySms({
      ...base,
      restaurantName: 'Café Zoë — “Tiramisù”',
      name: 'Zoë',
      offerDescription: 'A free tiramisù — on us! 🎂'
    });
    isOneSegment(body);
  });
});

describe('reviewRequestSms', () => {
  const reviewUrl = (origin: string) => `${origin}/review/${TOKEN}`;

  it('asks for the review with the whole sentence when there is room', () => {
    const { body } = reviewRequestSms({ restaurantName: 'Testaurant', reviewUrl: reviewUrl(PROD) });
    isOneSegment(body, 'Would you leave us a quick review?', reviewUrl(PROD));
  });

  it('shortens the ask for a long name on a longer origin', () => {
    const { body } = reviewRequestSms({
      restaurantName: LONG_NAME,
      reviewUrl: reviewUrl(PREVIEW_ORIGIN)
    });
    isOneSegment(body, 'review?', reviewUrl(PREVIEW_ORIGIN));
  });
});

describe('referralInviteSms', () => {
  const link = (origin: string) => `${origin}/r/a1b2c3d4e5f6`;
  const base = { restaurantName: 'Testaurant', reward: '$5 off $15', referralUrl: link(PROD) };

  it('makes the whole promise when there is room', () => {
    const { body } = referralInviteSms(base);
    isOneSegment(body, 'When a friend uses their welcome gift, you get $5 off $15:', link(PROD));
    expect(body.startsWith('Testaurant:')).toBe(true);
  });

  it('gives the promise up in steps, never the link or STOP', () => {
    for (const data of [
      { ...base, restaurantName: LONG_NAME },
      { ...base, referralUrl: link(PREVIEW_ORIGIN) },
      { restaurantName: LONG_NAME, referralUrl: link(PREVIEW_ORIGIN), reward: LONG_OFFER }
    ]) {
      isOneSegment(referralInviteSms(data).body, data.referralUrl);
    }
  });

  it('never quotes a reward so long it reads as a second sentence, and folds it to GSM-7', () => {
    expect(referralInviteSms({ ...base, reward: LONG_OFFER }).body).not.toContain(LONG_OFFER);
    const folded = referralInviteSms({ ...base, reward: `Free café crème ${EM_DASH} on us` });
    isOneSegment(folded.body);
    expect(folded.body).not.toContain(EM_DASH);
  });
});

describe('referralRewardSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    friendName: 'Alex Friend',
    offerDescription: '$5 off $15',
    promoCode: 'FRIEND5',
    offerUrl: offerAt(PROD)
  };

  it('names the friend by first name only, with the reward, its code and link', () => {
    const { body } = referralRewardSms(base);
    isOneSegment(body, 'Alex used their gift.', '$5 off $15', 'Code: FRIEND5', base.offerUrl);
    expect(body).not.toContain('Alex Friend');
  });

  it('says "a friend" when the friend has since left the list', () => {
    isOneSegment(referralRewardSms({ ...base, friendName: '' }).body, 'A friend used their gift.');
  });

  it('gives the greeting and the description up before the code, the link or STOP', () => {
    const { body } = referralRewardSms({
      ...base,
      restaurantName: LONG_NAME,
      offerDescription: LONG_OFFER,
      promoCode: 'LONGWEEKEND-2026'
    });
    isOneSegment(body, 'Your referral reward:', 'Code: LONGWEEKEND-2026', base.offerUrl);
    expect(body).not.toContain('Alex');
  });

  it('fits on a preview origin too', () => {
    const { body } = referralRewardSms({ ...base, offerUrl: offerAt(PREVIEW_ORIGIN) });
    isOneSegment(body, 'Code: FRIEND5', offerAt(PREVIEW_ORIGIN));
  });
});

describe('broadcastSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    body: 'Half price wings tonight.',
    offer: { promoCode: 'WINGS50', url: offerAt(PROD) }
  };

  it('carries the owner’s copy, the code and the link on an offer drop', () => {
    const { body } = broadcastSms(base);
    isOneSegment(body, 'Half price wings tonight.', 'Code: WINGS50', base.offer.url);
    expect(body.startsWith('Testaurant:')).toBe(true);
  });

  it('carries the link alone when the offer has no promo code', () => {
    const { body } = broadcastSms({ ...base, offer: { ...base.offer, promoCode: null } });
    isOneSegment(body, base.offer.url);
    expect(body).not.toContain('Code:');
  });

  it('is the copy and STOP alone on an announcement', () => {
    expect(broadcastSms({ ...base, offer: undefined }).body).toBe(
      'Testaurant: Half price wings tonight. Reply STOP to opt out'
    );
  });

  it('folds the punctuation an owner types', () => {
    const { body } = broadcastSms({ ...base, body: '“Half price” wings — tonight only… 🍗' });
    isOneSegment(body, '"Half price" wings - tonight only...');
  });

  it('clamps a body that outgrew its budget rather than paying for a second segment', () => {
    // Reachable only if the budget moved under a saved draft.
    isOneSegment(broadcastSms({ ...base, body: 'x'.repeat(400) }).body);
  });
});

describe('smsBodyBudget', () => {
  /** The composer's promise, filled to the last septet and sent. */
  function filled(opts: {
    origin: string;
    hasOffer: boolean;
    restaurantName: string;
    promoCode?: string | null;
  }) {
    return broadcastSms({
      restaurantName: opts.restaurantName,
      body: 'x'.repeat(smsBodyBudget(opts)),
      offer: opts.hasOffer
        ? { promoCode: opts.promoCode ?? null, url: offerAt(opts.origin) }
        : undefined
    }).body;
  }

  it('promises exactly the room the send has', () => {
    for (const opts of [
      { origin: PROD, hasOffer: false, restaurantName: 'Testaurant' },
      { origin: PROD, hasOffer: true, restaurantName: 'Testaurant', promoCode: 'WINGS50' },
      { origin: PROD, hasOffer: true, restaurantName: 'Testaurant', promoCode: null },
      { origin: PREVIEW_ORIGIN, hasOffer: true, restaurantName: 'Testaurant' },
      // The brand is clamped, so the promise holds for the clamped form.
      { origin: PROD, hasOffer: false, restaurantName: 'The Extraordinarily Long Restaurant' }
    ]) {
      expect(septets(filled(opts)), JSON.stringify(opts)).toBe(SMS_LIMIT);
    }
  });

  it('gives less room to a longer origin, name or code, and more with no code', () => {
    const budget = (over: Partial<Parameters<typeof smsBodyBudget>[0]> = {}) =>
      smsBodyBudget({ restaurantName: 'Ada', origin: PROD, hasOffer: true, ...over });
    expect(budget({ origin: PREVIEW_ORIGIN })).toBeLessThan(budget());
    expect(budget({ restaurantName: 'The Extraordinarily Long Restaurant' })).toBeLessThan(
      budget()
    );
    expect(budget({ promoCode: 'ABCDE' })).toBe(budget({ promoCode: 'AB' }) - 3);
    // No code also drops the "Code: " label from the tail.
    expect(budget({ promoCode: null })).toBeGreaterThan(budget({ promoCode: 'AB' }));
  });
});
