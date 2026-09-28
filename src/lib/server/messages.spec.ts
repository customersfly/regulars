import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS } from '$lib/constants';
import type { Redemption } from '$lib/redemption';
import { segments } from '$lib/sms';
import { PREVIEW_ORIGIN } from '../../tests/support/sms-fixtures';
import { confirmResubscribeEmail } from './email/templates/guest';
import { INK, monogram } from './email/templates/layout';
import { compose, messageTypeOf, type Message, type MessageType, type Sender } from './messages';

/**
 * Every guest message as `compose` renders it, on both channels: the links
 * each carries, what every guest email owes (footer, unsubscribe, logo, ink),
 * escaping, and how offers are worded for the restaurant's doors. Text budgets
 * are `sms/templates.spec.ts`'s.
 */

const GOOGLE_URL =
  'https://search.google.com/local/writereview?placeid=ChIJrTLr-GyuEmsRBfy61i59si0&hl=en';
const ORIGIN = 'https://customersfly.com';
const TOKEN = 'a'.repeat(32);
const OFFER_URL = `${ORIGIN}/go/${TOKEN}`;
const UNSUBSCRIBE = `${ORIGIN}/unsubscribe?token=unsub-token-1`;

const HOSTILE = '<img src=x onerror="alert(1)">';
// No whitespace: greetings take the first word of the name, and a payload that
// split at a space would be cut before it met the escaper.
const HOSTILE_NAME = '<img/src=x/onerror="alert(1)">';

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

const ALL = Object.entries(EXAMPLES) as [MessageType, Message][];
const OFFER_TYPES = ['welcome', 'reminder', 'birthday', 'referral-reward', 'broadcast'] as const;

const emailOf = (message: Message, from: Partial<Sender> = {}, to = guest, origin = ORIGIN) =>
  compose(message, { ...sender, ...from }, to, origin).email();

describe('every guest message', () => {
  it.each(ALL)('renders %s on both channels, with what an email owes', (_type, message) => {
    const composed = compose(message, sender, guest, ORIGIN);
    const email = composed.email();
    const sms = composed.sms();

    expect(email.subject).not.toBe('');
    expect(email.fromName).toBe('Testaurant');
    expect(email.replyTo).toBe('hello@testaurant.example');
    expect(email.listUnsubscribeUrl).toBe(UNSUBSCRIBE);
    expect(email.html).toContain(UNSUBSCRIBE);
    expect(email.text).toContain(UNSUBSCRIBE);
    // Who sends it and why the guest is getting it, in both bodies.
    for (const body of [email.html, email.text]) {
      expect(body).toContain('on behalf of Testaurant');
      expect(body).toContain('because you joined the Testaurant VIP list');
    }
    expect(sms.body.startsWith('Testaurant')).toBe(true);
    expect(segments(sms.body)).toBe(1);
  });

  it.each(ALL)('prints %s with the restaurant’s own postal address', (_type, message) => {
    // CAN-SPAM: the advertiser's address, and for a restaurant's offer that is the restaurant.
    const { html, text } = emailOf(message);
    for (const body of [html, text]) {
      expect(body).toContain('1 High Street, Testville');
      expect(body).not.toContain(COMPANY_ADDRESS);
    }
  });

  it('falls back to our address when the restaurant has none, or a blank one', () => {
    for (const address of [null, '']) {
      const email = emailOf(EXAMPLES.welcome, { address, contactEmail: null });
      expect(email.html).toContain(COMPANY_ADDRESS);
      expect(email.text).toContain(COMPANY_ADDRESS);
      expect(email.text).toContain(UNSUBSCRIBE);
      expect(email.replyTo).toBeUndefined();
    }
  });

  it.each(ALL)('never emits guest- or owner-supplied markup raw in %s', (_type, message) => {
    const hostile: Message =
      message.type === 'broadcast'
        ? { ...message, copy: { ...message.copy, body: HOSTILE } }
        : message;
    const { html } = emailOf(
      hostile,
      { address: '1 Smith & Sons <Suite 2>' },
      { name: HOSTILE_NAME, unsubscribeToken: 'unsub-token-1' }
    );
    expect(html).not.toContain(HOSTILE_NAME);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('1 Smith &amp; Sons &lt;Suite 2&gt;');
  });

  it('escapes a gift description, which the owner typed', () => {
    const { html } = emailOf({
      type: 'welcome',
      offer,
      gifts: [{ description: HOSTILE, promoCode: null }]
    });
    expect(html).not.toContain(HOSTILE);
    expect(html).toContain('&quot;alert(1)&quot;');
  });

  it('links every offer message to the offer page, on both channels', () => {
    for (const type of OFFER_TYPES) {
      const composed = compose(EXAMPLES[type], sender, guest, ORIGIN);
      expect(composed.email().html, type).toContain(OFFER_URL);
      expect(composed.email().text, type).toContain(OFFER_URL);
      expect(composed.sms().body, type).toContain(OFFER_URL);
    }
  });

  it('carries the guest’s own referral link in the invite', () => {
    const composed = compose(EXAMPLES['referral-invite'], sender, guest, ORIGIN);
    expect(composed.email().text).toContain(`${ORIGIN}/r/abc123`);
    expect(composed.sms().body).toContain(`${ORIGIN}/r/abc123`);
  });
});

describe('the restaurant’s mark', () => {
  const withLogo = (origin = ORIGIN) =>
    emailOf(EXAMPLES.welcome, { logoKey: 'abc.png' }, guest, origin);

  it('names the logo by slug, from the same origin as every other link', () => {
    // By slug and not by object key: the email outlives the object.
    const { html, text } = withLogo(PREVIEW_ORIGIN);
    expect(html).toContain(`<img src="${PREVIEW_ORIGIN}/testaurant/logo"`);
    // The name is printed right under it: a blocked image must not say it twice.
    expect(html).toContain('alt=""');
    expect(html.split('<img').length - 1).toBe(1);
    expect(html).not.toContain('abc.png');
    expect(text).not.toContain('/logo');
  });

  it('fits the logo to a box without distorting it', () => {
    // Email has no `object-fit`; both dimensions auto with both maxima keeps the ratio.
    const img = withLogo().html.match(/<img [^>]*>/)?.[0] ?? '';
    expect(img).toContain('width:auto;height:auto;max-width:240px;max-height:64px');
    // Outlook ignores max-*; the attribute is its ratio-keeping fallback.
    expect(img).toContain('height="64"');
  });

  it('falls back to a monogram, and always prints the name, since images are blocked by default', () => {
    const { html } = emailOf(EXAMPLES.welcome);
    expect(html).not.toContain('<img');
    expect(html).toContain(monogram('Testaurant'));
    expect(withLogo().html).toContain('>Testaurant</div>');
  });

  it('fills the disc, the rule, the ticket tab and the button with the restaurant’s ink', () => {
    const html = emailOf(EXAMPLES.welcome, { accent: 'terracotta' }).html;
    expect(html.split(`background:${INK.terracotta.fill}`).length - 1).toBe(4);
    expect(html).toContain(`color:${INK.terracotta.onFill}`);
    expect(html).not.toContain(INK.amber.fill);
  });

  it('prints in the house amber when the restaurant has no ink, or one this list does not know', () => {
    for (const accent of [null, 'chartreuse']) {
      expect(emailOf(EXAMPLES.welcome, { accent }).html).toContain(`background:${INK.amber.fill}`);
    }
  });
});

describe('an offer’s wording', () => {
  const single = (redemption: Redemption) =>
    [
      emailOf(EXAMPLES.welcome, { redemption }),
      emailOf(EXAMPLES.reminder, { redemption }),
      emailOf(EXAMPLES.birthday, { redemption })
    ] as const;

  it('sends an online restaurant’s guest to order, with the code at checkout', () => {
    for (const { html, text } of single('online')) {
      expect(html).toContain('Order online');
      // The stub names where the code goes, so the sentence does not repeat it.
      expect(html).toContain('Order online whenever you’re ready.');
      expect(html).toContain('>Use code at checkout</div>');
      expect(text).toContain(`Order online: ${OFFER_URL}`);
    }
  });

  it('sends a counter restaurant’s guest to staff, and says the code is for them', () => {
    for (const { html, text } of single('in-store')) {
      expect(html).not.toContain('Order online');
      expect(html).toContain('member of staff');
      expect(html).toContain('>Code for staff</div>');
      expect(html).not.toContain('checkout');
      expect(text).toContain('SWEET');
    }
  });

  it('offers both doors, and says where the code goes, when the restaurant has both', () => {
    for (const { html } of single('both')) {
      expect(html).toContain('Order online with the code at checkout, or show it to staff');
      expect(html).toContain('>Code at checkout or at the counter</div>');
      // The button names both doors' gift, not one door.
      expect(html).not.toMatch(/>Order online<\/a>/);
    }
  });

  it('asks the guest to pick when a welcome carries several gifts, each with its own code', () => {
    const { subject, html, text } = emailOf({
      type: 'welcome',
      offer,
      gifts: [gift, { description: 'A free starter', promoCode: null }]
    });
    expect(subject).toBe('Welcome to Testaurant: pick your gift inside');
    expect(html).toContain('Gift 1 of 2');
    expect(html).toContain('Pick my gift');
    expect(text).toContain('- A free dessert\n  Use code at checkout: SWEET\n- A free starter');
  });

  it('prints a code whole on its own line under its label, so a phone never splits it', () => {
    const { html } = emailOf(EXAMPLES.welcome);
    expect(html).toMatch(/>Use code at checkout<\/div>\n<div [^>]*>SWEET<\/div>/);
    expect(html).not.toContain('word-break:break-all');
  });

  it('says how to use the gift in the text body too, without pointing at a button', () => {
    for (const type of OFFER_TYPES) {
      const { html, text } = emailOf(EXAMPLES[type]);
      expect(text, type).toContain('Order online whenever you’re ready.');
      expect((html + text).toLowerCase(), type).not.toMatch(/\bbelow\b|\btap\b/);
    }
  });

  it('omits the code stub when the gift has none', () => {
    const { html, text } = emailOf({
      type: 'welcome',
      offer,
      gifts: [{ description: 'A free starter', promoCode: null }]
    });
    expect(html).not.toContain('Use code at checkout');
    expect(text).not.toContain('code');
  });

  it('carries no expiry: validity lives in the offer text', () => {
    for (const type of OFFER_TYPES) {
      const { html, text } = emailOf(EXAMPLES[type]);
      expect(html + text).not.toContain('Valid until');
    }
  });

  it('never calls a reminded offer a welcome gift, since birthdays and rewards are reminded too', () => {
    const { html, text } = emailOf(EXAMPLES.reminder);
    expect((html + text).toLowerCase()).not.toContain('welcome gift');
  });
});

describe('a one-time campaign', () => {
  const broadcast = (body: string, withOffer: boolean) =>
    emailOf({
      type: 'broadcast',
      copy: { subject: 'A word from us', body, smsBody: 'A word.' },
      offer: withOffer ? { ...offer, gift } : null
    });

  it('uses the owner’s subject and renders their line breaks, never their markup', () => {
    const { subject, html } = broadcast('First line.\n\n<b>Second</b> line.', false);
    expect(subject).toBe('A word from us');
    expect(html).toContain('First line.');
    expect(html).toContain('&lt;b&gt;Second&lt;/b&gt;');
    expect(html).not.toContain('<b>Second</b>');
  });

  it('carries the offer on a drop, and no offer or link on an announcement', () => {
    expect(broadcast('Hi.', true).html).toContain('Order online');
    const announcement = compose(
      { ...EXAMPLES.broadcast, offer: null } as Message,
      sender,
      guest,
      ORIGIN
    );
    expect(announcement.email().html).not.toContain('Order online');
    expect(announcement.email().text).not.toContain('/go/');
    expect(announcement.sms().body).not.toContain('/go/');
  });

  it('heads the email with the owner’s subject and previews the body, not the subject again', () => {
    const { html, text } = broadcast('We have a new chef.\n\nCome and try the menu.', false);
    expect(html).toContain('A word from us</h1>');
    expect(html).toContain('Hi Sam,</p>');
    expect(html).toMatch(/display:none[^>]*>We have a new chef\./);
    expect(text.startsWith('A word from us\n\nHi Sam,\n\nWe have a new chef.')).toBe(true);
  });

  it('cuts a long opening paragraph on a word for the inbox preview', () => {
    const words =
      'The patio is back from Friday and so is the long table under the vines, with room for twelve people and a menu made for sharing.';
    const { html } = broadcast(words, false);
    const preview = html.match(/display:none[^>]*>([^&]*)&#8199;/)?.[1] ?? '';
    expect(preview.endsWith('…')).toBe(true);
    const kept = preview.slice(0, -1);
    expect(kept.length).toBeLessThanOrEqual(110);
    expect(words.startsWith(kept)).toBe(true);
    expect(words.charAt(kept.length)).toMatch(/[\s,.;:]/);
  });

  it('words a drop’s button for the restaurant’s doors', () => {
    const counter = emailOf(EXAMPLES.broadcast, { redemption: 'in-store' });
    expect(counter.html).toContain('Show my offer');
    expect(counter.html).not.toContain('Order online');
  });
});

describe('the review request', () => {
  const composed = compose(EXAMPLES['review-request'], sender, guest, ORIGIN);

  it('sends the email straight to the restaurant’s own review page', () => {
    const email = composed.email();
    expect(email.html).toContain(GOOGLE_URL.replace(/&/g, '&amp;'));
    expect(email.text).toContain(GOOGLE_URL);
    // The short redirect exists to buy septets; an email has no such budget.
    expect(email.html).not.toContain('/review/');
    expect(email.subject).toBe('How was Testaurant?');
  });

  it('asks every guest the same way and never assumes a visit', () => {
    // A first use can be an online click, or a mail scanner's; and Google
    // forbids asking only the guests who enjoyed it.
    const { html, text } = composed.email();
    for (const body of [html, text]) {
      expect(body).not.toMatch(/coming back|see you again|if you enjoyed/i);
      expect(body).toContain('Review us on Google');
    }
  });

  it('sends the text through the short redirect, never the raw Google URL', () => {
    const sms = composed.sms();
    expect(sms.body).toContain(`${ORIGIN}/review/${TOKEN}`);
    expect(sms.body).not.toContain(GOOGLE_URL);
  });
});

describe('the resubscribe confirmation', () => {
  const RESUBSCRIBE = `${ORIGIN}/resubscribe?token=abc`;
  const confirm = (postalAddress?: string) =>
    confirmResubscribeEmail({
      restaurantName: 'Testaurant',
      resubscribeUrl: RESUBSCRIBE,
      postalAddress
    });

  it('carries the confirmation link, and the advertiser’s address, in both bodies', () => {
    const { html, text } = confirm('12 Harbour Row, Portland, ME 04101');
    for (const body of [html, text]) {
      expect(body).toContain(RESUBSCRIBE);
      expect(body).toContain('12 Harbour Row');
    }
    expect(confirm().html).toContain(COMPANY_ADDRESS);
  });

  it('is the one guest email with no unsubscribe link and no offer, deliberately', () => {
    // The reader is already unsubscribed, and an opted-out address gets no marketing.
    const { html, text, listUnsubscribeUrl } = confirm();
    expect(html + text).not.toContain('/unsubscribe');
    expect(listUnsubscribeUrl).toBeUndefined();
    expect(html).not.toContain('Order online');
  });

  it('tells a recipient who did not ask that ignoring it changes nothing', () => {
    // Anyone can type an address into the form.
    for (const body of [confirm().html, confirm().text]) {
      expect(body.toLowerCase()).toContain('ignore this email');
      expect(body.toLowerCase()).toContain('stay unsubscribed');
    }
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
