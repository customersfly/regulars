import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS } from '#lib/constants.js';
import {
  offerPath,
  offerUrl,
  referralUrl,
  resubscribeUrl,
  reviewUrl,
  unsubscribeUrl
} from '#lib/guest-links.js';
import { segments, STOP_NOTICE } from '#lib/sms.js';
import { ORIGIN } from '../../tests/support/clock';
import { confirmResubscribeEmail } from './email/templates/guest';
import { escapeHtml, INK } from './email/templates/layout';
import {
  compose,
  messageTypeOf,
  senderLetterhead,
  type Message,
  type MessageType,
  type Sender
} from './messages';

/**
 * Every guest message as `compose` renders it, on both channels: the link each
 * carries, what every guest email owes, escaping, and how an offer is worded
 * for the restaurant's doors. The layout's own rules are `email/templates.spec.ts`'s,
 * the text budgets `sms/templates.spec.ts`'s.
 */

const GOOGLE_URL =
  'https://search.google.com/local/writereview?placeid=ChIJrTLr-GyuEmsRBfy61i59si0&hl=en';
const TOKEN = 'a'.repeat(32);
const OFFER_URL = offerUrl(ORIGIN, TOKEN);
const REFERRAL_URL = referralUrl(ORIGIN, 'abc123');

const sender: Sender = {
  name: 'Testaurant',
  slug: 'testaurant',
  logoKey: null,
  accent: null,
  contactEmail: 'hello@testaurant.example',
  address: '1 High Street, Testville',
  redemption: 'online',
  orderingUrl: 'https://order.testaurant.example',
  orderingPhone: null,
  googleReviewUrl: GOOGLE_URL
};

const guest = { name: 'Sam Smith', unsubscribeToken: 'unsub-token-1' };
const UNSUBSCRIBE_URL = unsubscribeUrl(ORIGIN, guest.unsubscribeToken);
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

/**
 * Where each message sends the guest, by channel, and what it tells them about.
 * The review request's text takes the short redirect, which buys septets; its
 * email has no such budget and links to Google itself.
 */
const LINKS: Record<MessageType, { email: string; sms: string; says: string[] }> = {
  welcome: { email: OFFER_URL, sms: OFFER_URL, says: [gift.description] },
  reminder: { email: OFFER_URL, sms: OFFER_URL, says: [gift.description] },
  birthday: { email: OFFER_URL, sms: OFFER_URL, says: [gift.description] },
  'review-request': { email: GOOGLE_URL, sms: reviewUrl(ORIGIN, TOKEN), says: [] },
  'referral-invite': { email: REFERRAL_URL, sms: REFERRAL_URL, says: ['$5 off'] },
  'referral-reward': { email: OFFER_URL, sms: OFFER_URL, says: [gift.description] },
  broadcast: { email: OFFER_URL, sms: OFFER_URL, says: ['It is here.', gift.description] }
};

const emailOf = (message: Message, from: Partial<Sender> = {}, to = guest) =>
  compose(message, { ...sender, ...from }, to, ORIGIN).email();

/** Strips comments, so a guard reads code rather than prose. `[^:]` keeps `https://`. */
const codeOf = (file: string) =>
  readFileSync(file, 'utf8')
    .replaceAll(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll(/(^|[^:])\/\/.*$/gm, '$1');

describe('compose', () => {
  it.each(ALL)('composes %s on both channels, linking the page its token opens', (type, m) => {
    const composed = compose(m, sender, guest, ORIGIN);
    const email = composed.email();
    const sms = composed.sms();
    const link = LINKS[type];

    expect(email.subject).not.toBe('');
    expect(email.fromName).toBe(sender.name);
    expect(email.replyTo).toBe(sender.contactEmail);
    expect(email.html).toContain(`href="${escapeHtml(link.email)}"`);
    expect(email.text).toContain(link.email);
    if (link.sms !== link.email) expect(email.html + email.text).not.toContain(link.sms);
    for (const said of link.says) {
      expect(email.html).toContain(escapeHtml(said));
      expect(email.text).toContain(said);
    }

    // CAN-SPAM, added by bb3617d8: the unsubscribe link and the advertiser's
    // address, which for a restaurant's offer is the restaurant's.
    expect(email.listUnsubscribeUrl).toBe(UNSUBSCRIBE_URL);
    for (const body of [email.html, email.text]) {
      expect(body).toContain(UNSUBSCRIBE_URL);
      expect(body).toContain(sender.address);
      expect(body).not.toContain(COMPANY_ADDRESS);
    }

    // A2P: one shared number sends for every restaurant, so the name leads and STOP closes.
    expect(sms.body).toContain(link.sms);
    expect(sms.body.startsWith(sender.name)).toBe(true);
    expect(sms.body.endsWith(STOP_NOTICE)).toBe(true);
    expect(segments(sms.body)).toBe(1);
  });

  it('escapes restaurant and guest names and offer text in every message type', () => {
    const restaurant = '<script>alert("restaurant")</script>';
    // No whitespace: greetings take the first word of a name, and a payload
    // split at a space would be cut before it met the escaper.
    const name = '<img/src=x/onerror="alert(1)">';
    const text = '<iframe src="x"></iframe>';
    const address = '1 Smith & Sons <Suite 2>';
    const hostile = (m: Message): Message => {
      const g = { description: text, promoCode: null };
      switch (m.type) {
        case 'welcome':
        case 'reminder':
          return { ...m, gifts: [g] };
        case 'birthday':
          return { ...m, gift: g };
        case 'referral-invite':
          return { ...m, reward: text };
        case 'referral-reward':
          return { ...m, gift: g, friendName: name };
        case 'broadcast':
          return { ...m, copy: { ...m.copy, body: text }, offer: { ...offer, gift: g } };
        default:
          return m;
      }
    };

    for (const [type, m] of ALL) {
      const { html } = emailOf(hostile(m), { name: restaurant, address }, { ...guest, name });
      expect(html, type).not.toMatch(/<(?:script|img|iframe)/);
      expect(html, type).toContain(escapeHtml(restaurant));
      expect(html, type).toContain(escapeHtml(name));
      if (type !== 'review-request') expect(html, type).toContain(escapeHtml(text));
      expect(html, type).toContain(escapeHtml(address));
    }
  });

  it('spells guest links only through #lib/guest-links', () => {
    for (const file of [
      'src/lib/server/messages.ts',
      'src/lib/server/email/templates/guest.ts',
      'src/lib/server/sms/templates.ts'
    ]) {
      expect(codeOf(file), file).not.toMatch(/\/(?:go|review|r)\/|\/(?:un|re)subscribe\b|\/vip\b/);
    }
  });

  it('prints in the restaurant’s ink, and in the house amber for none or a key it does not know', () => {
    const inked = emailOf(EXAMPLES.welcome, { accent: 'terracotta' }).html;
    expect(inked).toContain(INK.terracotta.fill);
    expect(inked).not.toContain(INK.amber.fill);
    for (const accent of [null, 'chartreuse']) {
      expect(emailOf(EXAMPLES.welcome, { accent }).html, String(accent)).toContain(INK.amber.fill);
    }
  });
});

describe('an offer’s wording', () => {
  /**
   * What the code is for at each set of doors, and what the email must never
   * send the guest to. The doors are the mode narrowed by what the restaurant
   * has to order with: a phone with no site is a call, not an online order.
   */
  const PHONE = '+16175550142';
  const DOORS: [string, Partial<Sender>, { codeLabel: string; says: RegExp[]; never?: RegExp }][] =
    [
      [
        'online',
        { redemption: 'online' },
        { codeLabel: 'Use code at checkout', says: [/order online/i], never: /staff|call/i }
      ],
      [
        'online with a phone',
        { redemption: 'online', orderingPhone: PHONE },
        { codeLabel: 'Use code at checkout', says: [/order online/i], never: /staff/i }
      ],
      [
        // A setup gap, worded as online: the page or the 404 is the gap's to show.
        'online with neither yet',
        { redemption: 'online', orderingUrl: null },
        { codeLabel: 'Use code at checkout', says: [/order online/i], never: /staff|call/i }
      ],
      [
        'phone only',
        { redemption: 'online', orderingUrl: null, orderingPhone: PHONE },
        {
          codeLabel: 'Code for your order',
          says: [/call to order/i],
          never: /order online|checkout|staff/i
        }
      ],
      [
        'in-store',
        { redemption: 'in-store' },
        { codeLabel: 'Code for staff', says: [/staff/i], never: /order online|checkout|call/i }
      ],
      [
        'both',
        { redemption: 'both' },
        { codeLabel: 'Code at checkout or at the counter', says: [/order online/i, /staff/i] }
      ],
      [
        'phone and in store',
        { redemption: 'both', orderingUrl: null, orderingPhone: PHONE },
        {
          codeLabel: 'Code for your order or at the counter',
          says: [/call to order/i, /staff/i],
          never: /order online|checkout/i
        }
      ]
    ];

  it.each(DOORS)('words a %s restaurant’s offer for its doors', (_, from, doors) => {
    // A set of gifts and a single gift are worded by two different blocks.
    // A choice of gifts is worded by its own sentences too.
    const several: Message = {
      type: 'welcome',
      offer,
      gifts: [gift, { description: 'A free starter', promoCode: 'START' }]
    };
    for (const m of [EXAMPLES.welcome, several, EXAMPLES.birthday]) {
      const { html, text } = emailOf(m, from);
      expect(html, m.type).toContain(doors.codeLabel);
      expect(text, m.type).toContain(`${doors.codeLabel}: ${gift.promoCode}`);
      for (const says of doors.says) expect(html, m.type).toMatch(says);
      if (doors.never) expect(html, m.type).not.toMatch(doors.never);
    }
  });

  it('lets the guest pick from several gifts, each with its own code, behind one link', () => {
    const second = { description: 'A free starter', promoCode: 'START' };
    const message: Message = { type: 'welcome', offer, gifts: [gift, second] };
    const composed = compose(message, sender, guest, ORIGIN);
    const { html, text } = composed.email();
    for (const body of [html, text]) {
      for (const g of [gift, second]) {
        expect(body).toContain(g.description);
        expect(body).toContain(g.promoCode);
      }
    }
    // The pick happens on the offer page, so there is one door to it.
    expect(html.split(`href="${OFFER_URL}"`)).toHaveLength(2);
    // A text has room for no one code, so it carries none.
    expect(composed.sms().body).not.toContain('Code:');
  });

  it('prints no code when the gift has none', () => {
    const { html, text } = emailOf({
      type: 'welcome',
      offer,
      gifts: [{ description: 'A free starter', promoCode: null }]
    });
    expect(html).not.toContain('Use code at checkout');
    expect(text.toLowerCase()).not.toContain('code');
  });

  it('never calls a reminded offer a welcome gift, since birthdays and rewards are reminded too', () => {
    // f1573543
    const { html, text } = emailOf(EXAMPLES.reminder);
    expect((html + text).toLowerCase()).not.toContain('welcome gift');
  });

  it('names the step, never a place on the page, since the text body has no button', () => {
    for (const type of OFFER_TYPES) {
      const { html, text } = emailOf(EXAMPLES[type]);
      expect((html + text).toLowerCase(), type).not.toMatch(/\bbelow\b|\btap\b/);
    }
  });
});

describe('a one-time campaign', () => {
  const broadcast = (body: string, withOffer = false) =>
    emailOf({
      type: 'broadcast',
      copy: { subject: 'A word from us', body, smsBody: 'A word.' },
      offer: withOffer ? { ...offer, gift } : null
    });

  it('heads the email with the owner’s subject, greets the guest and keeps the owner’s paragraphs', () => {
    const { subject, html, text } = broadcast('First line.\nStill first.\n\nSecond paragraph.');
    expect(subject).toBe('A word from us');
    expect(text.startsWith('A word from us\n\nHi Sam,\n\nFirst line.')).toBe(true);
    expect(html).toMatch(/<p[^>]*>Hi Sam,<\/p>/);
    expect(html).toMatch(/<p[^>]*>First line\.<br \/>Still first\.<\/p>/);
    expect(html).toMatch(/<p[^>]*>Second paragraph\.<\/p>/);
  });

  it('previews the body’s opening in the inbox, cut on a word, not the subject again', () => {
    const words =
      'The patio is back from Friday and so is the long table under the vines, with room for twelve people and a menu made for sharing.';
    const { html } = broadcast(words);
    const preview = html.match(/>([^<>]*)…/)?.[1] ?? '';
    expect(preview.length).toBeGreaterThan(0);
    expect(preview.length).toBeLessThanOrEqual(110);
    expect(words.startsWith(preview)).toBe(true);
    expect(words.charAt(preview.length)).toMatch(/[\s,.;:]/);
  });

  it('carries no offer or link to one on an announcement, on either channel', () => {
    const announcement = compose(
      { ...EXAMPLES.broadcast, offer: null } as Message,
      sender,
      guest,
      ORIGIN
    );
    const { html, text } = announcement.email();
    for (const body of [html, text, announcement.sms().body]) {
      expect(body).not.toContain(offerPath(TOKEN));
    }
    expect(html).not.toContain(gift.description);
  });
});

describe('the review request', () => {
  it('asks every guest the same way and never assumes a visit', () => {
    // #152. A first use can be an online click, or a mail scanner's; and Google
    // forbids asking only the guests who enjoyed it.
    const { html, text } = emailOf(EXAMPLES['review-request']);
    expect(html + text).not.toMatch(/coming back|see you again|if you enjoyed/i);
  });
});

describe('the resubscribe confirmation', () => {
  const RESUBSCRIBE_URL = resubscribeUrl(ORIGIN, 'abc');
  const confirm = (from: Partial<Sender> = {}) =>
    confirmResubscribeEmail({
      ...senderLetterhead({ ...sender, ...from }, ORIGIN),
      resubscribeUrl: RESUBSCRIBE_URL
    });

  it('carries the confirmation link and the advertiser’s address, ours when it has none', () => {
    // b98cef8a: only this tokenised link can restore email consent.
    const { html, text } = confirm();
    for (const body of [html, text]) {
      expect(body).toContain(RESUBSCRIBE_URL);
      expect(body).toContain(sender.address);
    }
    expect(html).toContain(`href="${escapeHtml(RESUBSCRIBE_URL)}"`);
    expect(confirm({ address: null }).html).toContain(COMPANY_ADDRESS);
  });

  it('is the one guest email with no unsubscribe link and no offer, and says ignoring it is safe', () => {
    // The reader is already unsubscribed, an opted-out address gets no
    // marketing, and anyone can type an address into the form.
    const { html, text, listUnsubscribeUrl } = confirm();
    expect(listUnsubscribeUrl).toBeUndefined();
    expect(html + text).not.toContain('/unsubscribe');
    expect(html + text).not.toContain('/go/');
    for (const body of [html, text]) {
      expect(body.toLowerCase()).toContain('ignore this email');
      expect(body.toLowerCase()).toContain('stay unsubscribed');
    }
  });
});

describe('messageTypeOf', () => {
  it.each([
    // The stage decides first: an invite is ledgered under the referral campaign.
    ['referral-invite', 'referral', 'referral-invite'],
    ['initial', 'referral', 'referral-reward'],
    ['initial', 'birthday', 'birthday'],
    ['initial', 'welcome', 'welcome']
  ])('reads a %s row of a %s campaign as %s', (kind, campaign, type) => {
    expect(messageTypeOf(kind, campaign)).toBe(type);
  });
});
