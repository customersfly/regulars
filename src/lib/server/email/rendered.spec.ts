import { describe, expect, it } from 'vitest';
import type { Redemption } from '$lib/redemption';
import { compose, senderLetterhead, type Message, type Sender } from '../messages';
import { confirmResubscribeEmail } from './templates/guest';
import { signInOtpEmail } from './templates/sign-in-otp';
import { ownerInviteEmail } from './templates/owner-invite';

/**
 * Every email as it renders, kept as a file beside this spec so a change to the
 * markup shows up as a diff in review. Update with `npx vitest run -u` after
 * reading what changed. Content rules live in `messages.spec.ts`.
 */

const ORIGIN = 'https://customersfly.com';
const offer = { token: 'a'.repeat(32) };
const gifts = [
  { description: 'A free tiramisù on your next visit', promoCode: 'TIRAMISU' },
  { description: 'A complimentary limoncello with your first order', promoCode: null },
  { description: 'Garlic knots on the house', promoCode: 'KNOTS' }
];
const guest = { name: 'Sofia Russo', unsubscribeToken: 'unsub-token-1' };

const sender = (redemption: Redemption, over: Partial<Sender> = {}): Sender => ({
  name: 'Bella Vista Kitchen',
  slug: 'bella-vista-kitchen',
  logoKey: null,
  accent: null,
  contactEmail: 'hello@bellavista.example',
  address: '148 Mulberry Street, New York, NY 10013',
  redemption,
  googleReviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJexample',
  ...over
});

const CASES: [string, Message, Sender][] = [
  ['welcome-one-online', { type: 'welcome', offer, gifts: gifts.slice(0, 1) }, sender('online')],
  ['welcome-three-both', { type: 'welcome', offer, gifts }, sender('both')],
  [
    'welcome-two-in-store-logo-teal',
    { type: 'welcome', offer, gifts: gifts.slice(0, 2) },
    sender('in-store', { logoKey: 'logos/x.png', accent: 'teal' })
  ],
  ['reminder-both', { type: 'reminder', offer, gifts }, sender('both', { accent: 'burgundy' })],
  ['birthday-online', { type: 'birthday', offer, gift: gifts[0] }, sender('online')],
  ['review-request', { type: 'review-request', offer }, sender('both', { accent: 'forest' })],
  [
    'referral-invite',
    { type: 'referral-invite', referralCode: 'sofia-ref01', reward: '$5 off $15', cap: 5 },
    sender('both')
  ],
  [
    'referral-reward',
    {
      type: 'referral-reward',
      offer,
      gift: { description: '$5 off $15', promoCode: null },
      friendName: 'Marco'
    },
    sender('in-store', { accent: 'plum' })
  ],
  [
    'broadcast-offer',
    {
      type: 'broadcast',
      copy: {
        subject: 'Our patio opens Friday',
        body: 'The patio is back from Friday.\n\nBring a friend and the first round of limoncello is on us.',
        smsBody: 'Patio opens Friday.'
      },
      offer: { ...offer, gift: gifts[1] }
    },
    sender('both', { accent: 'navy' })
  ],
  [
    'broadcast-announcement',
    {
      type: 'broadcast',
      copy: {
        subject: 'Closed Monday for a private event',
        body: 'We are closed on Monday 14 October for a private event. See you Tuesday.',
        smsBody: 'Closed Monday.'
      },
      offer: null
    },
    sender('online', { address: null, contactEmail: null })
  ]
];

describe('rendered emails', () => {
  for (const [name, message, from] of CASES) {
    it(name, async () => {
      const email = compose(message, from, guest, ORIGIN).email();
      await expect(`Subject: ${email.subject}\n\n${email.html}`).toMatchFileSnapshot(
        `./__rendered__/${name}.html`
      );
      await expect(email.text).toMatchFileSnapshot(`./__rendered__/${name}.txt`);
    });
  }

  it('resubscribe confirmation', async () => {
    const email = confirmResubscribeEmail({
      ...senderLetterhead(sender('both', { accent: 'olive' }), ORIGIN),
      resubscribeUrl: `${ORIGIN}/resubscribe?token=unsub-token-1`
    });
    await expect(`Subject: ${email.subject}\n\n${email.html}`).toMatchFileSnapshot(
      './__rendered__/resubscribe.html'
    );
  });

  it('sign-in code and owner invite', async () => {
    const otp = signInOtpEmail({ otp: '482913', expiresMinutes: 10 });
    await expect(`Subject: ${otp.subject}\n\n${otp.html}`).toMatchFileSnapshot(
      './__rendered__/sign-in-otp.html'
    );
    const invite = ownerInviteEmail({
      name: 'Rosa Almeida',
      restaurantName: 'Bella Vista Kitchen',
      loginUrl: `${ORIGIN}/login`
    });
    await expect(`Subject: ${invite.subject}\n\n${invite.html}`).toMatchFileSnapshot(
      './__rendered__/owner-invite.html'
    );
  });
});
