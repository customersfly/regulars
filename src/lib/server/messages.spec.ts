import { describe, expect, it } from 'vitest';
import { segments } from '$lib/sms';
import { compose, messageTypeOf, type Message, type MessageType, type Sender } from './messages';

/**
 * Every message type, on both channels. The template specs cover wording and
 * layout; these cover what the catalogue owns: which links each message
 * carries, on which channel, and what every guest email must include.
 */

const GOOGLE_URL =
  'https://search.google.com/local/writereview?placeid=ChIJrTLr-GyuEmsRBfy61i59si0&hl=en';
const ORIGIN = 'https://customersfly.com';
const TOKEN = 'a'.repeat(32);

const sender: Sender = {
  name: 'Testaurant',
  slug: 'testaurant',
  logoKey: null,
  accent: null,
  contactEmail: 'hello@testaurant.example',
  address: '1 High Street, Testville',
  redemption: 'online',
  googleReviewUrl: GOOGLE_URL
};

const guest = { name: 'Sam Smith', unsubscribeToken: 'unsub-token-1' };
const offer = { token: TOKEN };
const gift = { description: 'A free dessert', promoCode: 'SWEET' };

const EXAMPLES: Record<MessageType, Message> = {
  welcome: { type: 'welcome', offer, gifts: [gift] },
  reminder: { type: 'reminder', offer, gifts: [gift] },
  birthday: { type: 'birthday', offer, gift },
  'review-request': { type: 'review-request', offer },
  'referral-invite': { type: 'referral-invite', referralCode: 'abc123', reward: '$5 off', cap: 5 },
  'referral-reward': { type: 'referral-reward', offer, gift, friendName: 'Marco' },
  broadcast: {
    type: 'broadcast',
    copy: { subject: 'Summer menu', body: 'It is here.', smsBody: 'Summer menu is here.' },
    offer: { ...offer, gift }
  }
};

describe('every guest message', () => {
  for (const [type, message] of Object.entries(EXAMPLES)) {
    it(`renders ${type} on both channels, with the footer an email owes`, () => {
      const composed = compose(message, sender, guest, ORIGIN);
      const email = composed.email();
      const sms = composed.sms();

      expect(email.subject).not.toBe('');
      expect(email.listUnsubscribeUrl).toBe(`${ORIGIN}/unsubscribe?token=unsub-token-1`);
      expect(email.text).toContain('unsubscribe?token=unsub-token-1');
      expect(email.replyTo).toBe('hello@testaurant.example');
      expect(sms.body.startsWith('Testaurant')).toBe(true);
      expect(segments(sms.body)).toBe(1);
    });
  }

  it('links every offer message to the offer page, on both channels', () => {
    for (const type of [
      'welcome',
      'reminder',
      'birthday',
      'referral-reward',
      'broadcast'
    ] as const) {
      const composed = compose(EXAMPLES[type], sender, guest, ORIGIN);
      expect(composed.email().text, type).toContain(`${ORIGIN}/go/${TOKEN}`);
      expect(composed.sms().body, type).toContain(`${ORIGIN}/go/${TOKEN}`);
    }
  });

  it('leaves the offer link out of an announcement', () => {
    const composed = compose(
      { ...EXAMPLES.broadcast, offer: null } as Message,
      sender,
      guest,
      ORIGIN
    );
    expect(composed.email().text).not.toContain('/go/');
    expect(composed.sms().body).not.toContain('/go/');
  });

  it('carries the guest’s own referral link in the invite', () => {
    const composed = compose(EXAMPLES['referral-invite'], sender, guest, ORIGIN);
    expect(composed.email().text).toContain(`${ORIGIN}/r/abc123`);
    expect(composed.sms().body).toContain(`${ORIGIN}/r/abc123`);
  });

  it('names the logo by slug, from the same origin as every other link', () => {
    // By slug and not by object key: the email outlives the object.
    const preview = 'https://pr-142-customersfly.customersfly.workers.dev';
    const email = compose(
      EXAMPLES.welcome,
      { ...sender, logoKey: 'abc.png' },
      guest,
      preview
    ).email();
    expect(email.html).toContain(`<img src="${preview}/testaurant/logo"`);
    expect(email.html).not.toContain('abc.png');
    expect(compose(EXAMPLES.welcome, sender, guest, ORIGIN).email().html).not.toContain('<img');
  });

  it('keeps the unsubscribe link when the restaurant has no address to print', () => {
    const email = compose(
      EXAMPLES.welcome,
      { ...sender, contactEmail: null, address: null },
      guest,
      ORIGIN
    ).email();
    expect(email.text).toContain('unsubscribe?token=unsub-token-1');
    expect(email.replyTo).toBeUndefined();
  });
});

describe('the review request', () => {
  const composed = compose(EXAMPLES['review-request'], sender, guest, ORIGIN);

  it('sends the email straight to the restaurant’s own review page', () => {
    const email = composed.email();
    // Escaped in the markup, bare in the plain-text part.
    expect(email.html).toContain(GOOGLE_URL.replace(/&/g, '&amp;'));
    expect(email.text).toContain(GOOGLE_URL);
    // The short redirect exists to buy septets; an email has no such budget.
    expect(email.html).not.toContain('/review/');
    expect(email.subject).toBe('How was your visit to Testaurant?');
  });

  it('sends the text through the short redirect, never the raw Google URL', () => {
    const sms = composed.sms();
    expect(sms.body).toContain(`${ORIGIN}/review/${TOKEN}`);
    expect(sms.body).not.toContain(GOOGLE_URL);
    expect(segments(sms.body)).toBe(1);
  });

  it('still fits one segment on a preview deployment, whose origin is longer', () => {
    const sms = compose(
      EXAMPLES['review-request'],
      { ...sender, name: 'The Extraordinarily Long Restaurant Name Company Limited' },
      guest,
      'https://pr-142-customersfly.customersfly.workers.dev'
    ).sms();
    expect(segments(sms.body)).toBe(1);
  });
});

describe('messageTypeOf', () => {
  it('reads the stage first, then the campaign', () => {
    expect(messageTypeOf('reminder', 'birthday')).toBe('reminder');
    expect(messageTypeOf('review-request', 'welcome')).toBe('review-request');
    // An invite is ledgered under the referral campaign, and is still an invite.
    expect(messageTypeOf('referral-invite', 'referral')).toBe('referral-invite');
    expect(messageTypeOf('initial', 'referral')).toBe('referral-reward');
    expect(messageTypeOf('initial', 'birthday')).toBe('birthday');
    expect(messageTypeOf('initial', 'broadcast')).toBe('broadcast');
    expect(messageTypeOf('initial', 'welcome')).toBe('welcome');
  });
});
