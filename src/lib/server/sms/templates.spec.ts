import { describe, expect, it } from 'vitest';
import { SITE_URL } from '#lib/constants.js';
import { offerUrl, referralUrl, reviewUrl } from '#lib/guest-links.js';
import { clampBrand, gsm7, segments, septets, SMS_LIMIT, STOP_NOTICE } from '#lib/sms.js';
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
 * first and the STOP notice last, with what gives way, in order, under a long
 * name, a long offer and a longer origin. Budgets are measured on production's
 * origin, and on a Worker Preview's, which is longer. `messages.spec.ts` covers
 * which link each message carries.
 */

const TOKEN = 'a'.repeat(32);
const LONG_CODE = 'LONGWEEKEND-2026';
/** Spelled by code point: no spec or copy carries the character itself (AGENTS.md). */
const EM_DASH = String.fromCodePoint(0x2014);

interface Input {
  restaurantName: string;
  guestName: string;
  friendName: string;
  offerDescription: string;
  reward: string;
  promoCode: string | null;
  origin: string;
}

const ORDINARY: Input = {
  restaurantName: 'Testaurant',
  guestName: 'Nadia Rahman',
  friendName: 'Alex Friend',
  offerDescription: 'A free starter',
  reward: '$5 off $15',
  promoCode: 'SWEET',
  origin: SITE_URL
};

interface Text {
  label: string;
  body: string;
  /** The tail, which is never trimmed: the code when there is one, and the link. */
  tail: string[];
  /** What it says when nothing has to give way. */
  whole: string[];
  /** What it never says, whatever the room. */
  never: string[];
}

/** Every guest text, from one set of inputs. */
function everyText(input: Input): Text[] {
  const url = offerUrl(input.origin, TOKEN);
  const offer = {
    restaurantName: input.restaurantName,
    offerDescription: input.offerDescription,
    promoCode: input.promoCode,
    offerUrl: url
  };
  const offerTail = [...(input.promoCode ? [`Code: ${input.promoCode}`] : []), url];
  const described = [input.offerDescription];
  const review = reviewUrl(input.origin, TOKEN);
  const referral = referralUrl(input.origin, 'a1b2c3d4e5f6');
  return [
    {
      label: 'welcome',
      body: welcomeOfferSms(offer).body,
      tail: offerTail,
      whole: [`${input.restaurantName} VIP:`, ...described],
      never: []
    },
    {
      label: 'reminder',
      body: reminderSms(offer).body,
      tail: offerTail,
      whole: ['Your gift is still waiting.', ...described],
      never: []
    },
    {
      label: 'birthday',
      body: birthdaySms({ ...offer, name: input.guestName }).body,
      tail: offerTail,
      whole: ['Happy birthday, Nadia!', ...described],
      never: ['Rahman']
    },
    {
      label: 'review request',
      body: reviewRequestSms({ restaurantName: input.restaurantName, reviewUrl: review }).body,
      tail: [review],
      whole: ['Would you leave us a quick review?'],
      never: []
    },
    {
      label: 'referral invite',
      body: referralInviteSms({
        restaurantName: input.restaurantName,
        reward: input.reward,
        referralUrl: referral
      }).body,
      tail: [referral],
      whole: [`you get ${input.reward}:`],
      never: []
    },
    {
      label: 'referral reward',
      body: referralRewardSms({ ...offer, friendName: input.friendName }).body,
      tail: offerTail,
      whole: ['Alex used their gift.', ...described],
      never: ['Alex Friend']
    },
    {
      label: 'broadcast',
      body: broadcastSms({
        restaurantName: input.restaurantName,
        body: input.offerDescription,
        offer: { promoCode: input.promoCode, url }
      }).body,
      tail: offerTail,
      whole: described,
      never: []
    }
  ];
}

/** Always true of a text, whatever gave way. */
function holdsTheBudget(body: string, label: string) {
  expect(septets(body), label).toBeLessThanOrEqual(SMS_LIMIT);
  expect(segments(body), label).toBe(1);
  expect(body.endsWith(STOP_NOTICE), label).toBe(true);
}

describe('every guest text', () => {
  const BRANCHES: [string, Partial<Input>, (text: Text) => void][] = [
    [
      'says everything when it fits',
      {},
      (text) => {
        for (const part of text.whole) expect(text.body, text.label).toContain(part);
      }
    ],
    [
      'trims a long restaurant name',
      { restaurantName: LONG_NAME },
      (text) => expect(text.body, text.label).not.toContain(LONG_NAME)
    ],
    [
      'trims a long offer',
      { offerDescription: LONG_OFFER, reward: LONG_OFFER },
      (text) => expect(text.body, text.label).not.toContain(LONG_OFFER)
    ],
    ['fits the longer links of a preview origin', { origin: PREVIEW_ORIGIN }, () => {}],
    [
      'folds what GSM-7 lacks rather than switching to UCS-2',
      {
        // One character outside it switches the whole text to UCS-2 and halves the budget.
        restaurantName: `Café Zoë ${EM_DASH} “Tiramisù”`,
        guestName: 'Zoë',
        offerDescription: `“Tiramisù” ${EM_DASH} on us… 🎂`,
        reward: `Free café crème ${EM_DASH} on us`
      },
      (text) => {
        expect(gsm7(text.body), text.label).toBe(text.body);
        expect(text.body, text.label).not.toContain(EM_DASH);
      }
    ]
  ];

  it.each(BRANCHES)(
    '%s, and keeps the name first, the code, the link and STOP',
    (_, over, check) => {
      const input = { ...ORDINARY, ...over };
      for (const text of everyText(input)) {
        holdsTheBudget(text.body, text.label);
        expect(text.body.startsWith(clampBrand(input.restaurantName)), text.label).toBe(true);
        for (const part of text.tail) expect(text.body, text.label).toContain(gsm7(part));
        for (const part of text.never) expect(text.body, text.label).not.toContain(part);
        check(text);
      }
    }
  );
});

describe('what gives way', () => {
  const at = (origin: string) => offerUrl(origin, TOKEN);
  const offer = {
    restaurantName: LONG_NAME,
    offerDescription: 'A free starter on your next visit',
    promoCode: 'BOGOPIZZA',
    offerUrl: at(SITE_URL)
  };
  const longest = { promoCode: LONG_CODE, offerUrl: at(PREVIEW_ORIGIN) };

  const STEPS: [string, string, { keeps: string[]; drops: string[] }][] = [
    [
      // A code this long on a preview origin is the one way to run out of room for "VIP".
      'the welcome gives up "VIP" before the code or the link',
      welcomeOfferSms({ ...offer, ...longest, promoCode: 'SUMMER-WEEKEND-2026' }).body,
      { keeps: ['Code: SUMMER-WEEKEND-2026', longest.offerUrl], drops: [' VIP:'] }
    ],
    [
      'the reminder gives up the description before the nudge',
      reminderSms(offer).body,
      { keeps: ['Your gift is still waiting.', 'Code: BOGOPIZZA'], drops: ['free starter'] }
    ],
    [
      'the reminder gives up the nudge before a second segment',
      reminderSms({ ...offer, ...longest }).body,
      { keeps: [`Code: ${LONG_CODE}`, longest.offerUrl], drops: ['still waiting'] }
    ],
    [
      'the birthday gives up the guest’s name before a second segment',
      birthdaySms({
        ...offer,
        restaurantName: 'Testaurant',
        name: 'Maximilianoooooo',
        offerUrl: at(PREVIEW_ORIGIN)
      }).body,
      { keeps: ['Happy birthday!', 'Code: BOGOPIZZA'], drops: ['Maximiliano'] }
    ],
    [
      'an ask gives way to a shorter one, never the link',
      reviewRequestSms({ restaurantName: LONG_NAME, reviewUrl: reviewUrl(PREVIEW_ORIGIN, TOKEN) })
        .body,
      { keeps: ['review?', reviewUrl(PREVIEW_ORIGIN, TOKEN)], drops: ['quick review'] }
    ],
    [
      'the invite never quotes a reward so long it reads as a second sentence',
      referralInviteSms({
        restaurantName: 'Testaurant',
        reward: LONG_OFFER,
        referralUrl: referralUrl(SITE_URL, 'a1b2c3d4e5f6')
      }).body,
      { keeps: [referralUrl(SITE_URL, 'a1b2c3d4e5f6')], drops: [LONG_OFFER] }
    ],
    [
      'the reward says "a friend" when the friend has since left the list',
      referralRewardSms({ ...offer, restaurantName: 'Testaurant', friendName: '' }).body,
      { keeps: ['A friend used their gift.'], drops: [] }
    ],
    [
      'the reward gives up the greeting before the code or the link',
      referralRewardSms({
        ...offer,
        offerDescription: LONG_OFFER,
        promoCode: LONG_CODE,
        friendName: 'Alex Friend'
      }).body,
      { keeps: ['Your referral reward:', `Code: ${LONG_CODE}`, offer.offerUrl], drops: ['Alex'] }
    ]
  ];

  it.each(STEPS)('%s', (label, body, { keeps, drops }) => {
    holdsTheBudget(body, label);
    for (const part of keeps) expect(body).toContain(part);
    for (const part of drops) expect(body).not.toContain(part);
  });
});

describe('the A2P wording', () => {
  it('leads with the restaurant and ends on the STOP notice, word for word', () => {
    // CTIA requires the opt-out on a programme's first message, and one shared
    // number sends for every restaurant, so every text carries it. HELP is
    // answered by the Messaging Service, so no text spends septets on it.
    expect(STOP_NOTICE).toBe('Reply STOP to opt out');
    expect(
      broadcastSms({ restaurantName: 'Testaurant', body: 'Half price wings tonight.' }).body
    ).toBe('Testaurant: Half price wings tonight. Reply STOP to opt out');
    const welcome = welcomeOfferSms({
      restaurantName: 'Testaurant',
      offerDescription: 'A free starter',
      promoCode: null,
      offerUrl: offerUrl(SITE_URL, TOKEN)
    }).body;
    expect(welcome).toBe(
      `Testaurant VIP: A free starter. ${offerUrl(SITE_URL, TOKEN)} Reply STOP to opt out`
    );
  });
});

describe('smsBodyBudget', () => {
  it('promises the composer exactly the room the send has', () => {
    for (const opts of [
      { origin: SITE_URL, hasOffer: false, restaurantName: 'Testaurant' },
      { origin: SITE_URL, hasOffer: true, restaurantName: 'Testaurant', promoCode: 'WINGS50' },
      { origin: SITE_URL, hasOffer: true, restaurantName: 'Testaurant', promoCode: null },
      { origin: PREVIEW_ORIGIN, hasOffer: true, restaurantName: 'Testaurant' },
      // The brand is clamped, so the promise holds for the clamped form.
      { origin: SITE_URL, hasOffer: false, restaurantName: LONG_NAME }
    ]) {
      const body = broadcastSms({
        restaurantName: opts.restaurantName,
        body: 'x'.repeat(smsBodyBudget(opts)),
        offer: opts.hasOffer
          ? { promoCode: opts.promoCode ?? null, url: offerUrl(opts.origin, TOKEN) }
          : undefined
      }).body;
      expect(septets(body), JSON.stringify(opts)).toBe(SMS_LIMIT);
    }
  });
});
