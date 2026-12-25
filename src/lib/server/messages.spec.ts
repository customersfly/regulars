import { describe, expect, it } from 'vitest';
import { brand } from '#lib/brand.js';
import { offerUrl, referralUrl, reviewUrl, unsubscribeUrl } from '#lib/guest-links.js';
import { segments, STOP_NOTICE } from '#lib/sms.js';
import { escapeHtml } from './email/templates/layout.ts';
import { compose, previewMessage, type GuestMessage, type Sender } from './messages.ts';

// Every guest message as `compose` renders it on both channels: what every guest email owes
// (why, unsubscribe, address, light only), escaping, and the text's one-segment rules. The
// text budgets in detail are sms/templates.spec.ts's.

const ORIGIN = 'https://regulars.example';
const GOOGLE_URL = 'https://search.google.com/local/writereview?placeid=ChIJ-abc&hl=en';
const TOKEN = 'a'.repeat(32);
const LONG_NAME = 'The Extraordinarily Long Restaurant Name Company Limited';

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
  googleReviewUrl: GOOGLE_URL,
};
const guest = { name: 'Sam Smith', unsubscribeToken: 'unsub-token-1' };
const UNSUBSCRIBE_URL = unsubscribeUrl(ORIGIN, guest.unsubscribeToken);
const gift = { description: 'A free dessert', promoCode: 'SWEET' };

const EXAMPLES: GuestMessage[] = [
  { kind: 'welcome', token: TOKEN, gifts: [gift] },
  { kind: 'reminder', token: TOKEN, gifts: [gift] },
  { kind: 'birthday', token: TOKEN, gift },
  { kind: 'review-request', token: TOKEN },
  { kind: 'referral-invite', referralCode: 'abc123', reward: '$5 off', cap: 5 },
  { kind: 'referral-reward', token: TOKEN, gift, friendName: 'Marco Polo' },
  {
    kind: 'broadcast',
    copy: { subject: 'Summer menu', body: 'It is here.', smsBody: 'Summer menu is here.' },
    offer: { token: TOKEN, gift },
  },
  {
    kind: 'broadcast',
    copy: { subject: 'We are closed Monday', body: 'See you Tuesday.', smsBody: 'Closed Monday.' },
    offer: null,
  },
];

/** Where each message sends the guest: the review text takes the short redirect. */
const LINKS: Record<GuestMessage['kind'], { email: string; sms: string }> = {
  welcome: { email: offerUrl(ORIGIN, TOKEN), sms: offerUrl(ORIGIN, TOKEN) },
  reminder: { email: offerUrl(ORIGIN, TOKEN), sms: offerUrl(ORIGIN, TOKEN) },
  birthday: { email: offerUrl(ORIGIN, TOKEN), sms: offerUrl(ORIGIN, TOKEN) },
  'review-request': { email: GOOGLE_URL, sms: reviewUrl(ORIGIN, TOKEN) },
  'referral-invite': { email: referralUrl(ORIGIN, 'abc123'), sms: referralUrl(ORIGIN, 'abc123') },
  'referral-reward': { email: offerUrl(ORIGIN, TOKEN), sms: offerUrl(ORIGIN, TOKEN) },
  broadcast: { email: offerUrl(ORIGIN, TOKEN), sms: offerUrl(ORIGIN, TOKEN) },
};

const label = (m: GuestMessage) =>
  `${m.kind}${m.kind === 'broadcast' && !m.offer ? ' (announcement)' : ''}`;

describe('compose', () => {
  it.each(EXAMPLES.map((m) => [label(m), m] as const))(
    'gives %s an unsubscribe link and header, the address, a reason and its link',
    (_, m) => {
      const email = compose(m, sender, guest, ORIGIN).email();
      expect(email.headers).toEqual({ 'List-Unsubscribe': `<${UNSUBSCRIBE_URL}>` });
      expect(email.fromName).toBe(sender.name);
      expect(email.replyTo).toBe(sender.contactEmail);
      expect(email.html).toContain('<meta name="color-scheme" content="light" />');
      expect(email.html).toContain(`href="${UNSUBSCRIBE_URL}"`);
      expect(email.text).toContain(`Unsubscribe: ${UNSUBSCRIBE_URL}`);
      expect(email.text).toContain(`Sent by ${brand.name} on behalf of Testaurant`);
      for (const body of [email.html, email.text]) {
        expect(body).toContain(sender.address);
        expect(body).toContain('you joined the Testaurant VIP list');
      }
      const isOffer = !(m.kind === 'broadcast' && !m.offer);
      if (isOffer) expect(email.html).toContain(`href="${escapeHtml(LINKS[m.kind].email)}"`);
      else expect(email.html).not.toContain('/go/');
    },
  );

  it('falls back to the operator’s postal address for a restaurant with none', () => {
    const { html, text } = compose(
      EXAMPLES[0],
      { ...sender, address: null },
      guest,
      ORIGIN,
    ).email();
    expect(html).toContain(escapeHtml(brand.postalAddress));
    expect(text).toContain(brand.postalAddress);
  });

  it('escapes a hostile restaurant name, guest name and gift text in every message', () => {
    const hostile = '<script>alert("x")</script>';
    const name = '<img/src=x/onerror="alert(1)">';
    const text = '<iframe src="x"></iframe>';
    const g = { description: text, promoCode: null };
    for (const m of EXAMPLES) {
      const evil: GuestMessage =
        m.kind === 'welcome' || m.kind === 'reminder'
          ? { ...m, gifts: [g] }
          : m.kind === 'birthday'
            ? { ...m, gift: g }
            : m.kind === 'referral-invite'
              ? { ...m, reward: text }
              : m.kind === 'referral-reward'
                ? { ...m, gift: g, friendName: name }
                : m.kind === 'broadcast'
                  ? { ...m, copy: { ...m.copy, subject: text, body: text } }
                  : m;
      const { html } = compose(
        evil,
        { ...sender, name: hostile },
        { ...guest, name },
        ORIGIN,
      ).email();
      expect(html, m.kind).not.toMatch(/<(?:script|img\/|iframe)/);
      expect(html, m.kind).toContain(escapeHtml(hostile));
      expect(html, m.kind).toContain(escapeHtml(name));
    }
  });

  it.each(EXAMPLES.map((m) => [label(m), m] as const))(
    'texts %s in one segment under the longest name, name first, its link, then STOP',
    (_, m) => {
      const body = compose(m, { ...sender, name: LONG_NAME }, guest, ORIGIN).sms();
      expect(segments(body)).toBe(1);
      expect(body.startsWith('The Extraordinarily')).toBe(true);
      if (m.kind !== 'broadcast' || m.offer) expect(body).toContain(LINKS[m.kind].sms);
      expect(body.endsWith(` ${STOP_NOTICE}`)).toBe(true);
    },
  );

  it('words the STOP notice exactly as the carriers require', () => {
    expect(STOP_NOTICE).toBe('Reply STOP to opt out');
  });

  it('texts several gifts as a count with no code, and emails each with its code', () => {
    const second = { description: 'A free starter', promoCode: 'START' };
    const composed = compose(
      { kind: 'welcome', token: TOKEN, gifts: [gift, second] },
      sender,
      guest,
      ORIGIN,
    );
    expect(composed.sms()).toContain('Pick one of 2 gifts');
    expect(composed.sms()).not.toContain('Code:');
    const { text } = composed.email();
    expect(text).toContain('Use code at checkout: SWEET');
    expect(text).toContain('Use code at checkout: START');
  });
});

describe('previewMessage', () => {
  it('renders exactly what the send composes, to the sample guest', () => {
    const preview = previewMessage(EXAMPLES[0], sender, ORIGIN);
    const sent = compose(
      EXAMPLES[0],
      sender,
      { name: 'Sofia', unsubscribeToken: 'sample' },
      ORIGIN,
    );
    expect(preview.email.html).toBe(sent.email().html);
    expect(preview.sms).toEqual({ body: sent.sms(), segments: 1 });
    expect(previewMessage(EXAMPLES[0], sender, ORIGIN, { texts: false }).sms).toBeNull();
  });
});
