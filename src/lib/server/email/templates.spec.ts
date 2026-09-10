import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS } from '$lib/constants';
import type { EmailMessage } from './resend';
import { birthdayEmail } from './templates/birthday';
import { broadcastEmail } from './templates/broadcast';
import { confirmResubscribeEmail } from './templates/confirm-resubscribe';
import { jobHealthEmail } from './templates/job-health';
import { monogramLetter } from '$lib/monogram';
import { escapeHtml, monogram } from './templates/layout';
import { contactMessageEmail } from './templates/contact-message';
import { leadNotificationEmail } from './templates/lead-notification';
import { reminderEmail } from './templates/reminder';
import { reviewRequestEmail } from './templates/review-request';
import { signInOtpEmail } from './templates/sign-in-otp';
import { welcomeOfferEmail } from './templates/welcome-offer';

const EXPIRES = new Date('2026-07-29T03:59:59.999Z');

// A guest chooses their own name at signup, and an owner writes their own
// broadcast body. Both end up inside an HTML email.
const HOSTILE = '<img src=x onerror="alert(1)">';
// The name variant has no whitespace: greetings take the first word of the
// name (`$lib/guest-name`), and a payload that splits at a space would be
// truncated to `<img` before it ever met the escaper — proving nothing. Slashes
// separate attributes just as well, so this is the same live payload.
const HOSTILE_NAME = '<img/src=x/onerror="alert(1)">';
const UNSUBSCRIBE = 'https://test.local/unsubscribe?token=abc';
const LOGO = 'https://test.local/testaurant/logo';

const welcome = (postalAddress?: string, logoUrl?: string) =>
  welcomeOfferEmail({
    restaurantName: 'Testaurant',
    name: HOSTILE_NAME,
    offers: [{ description: HOSTILE, promoCode: 'BOGOPIZZA' }],
    offerUrl: 'https://test.local/go/tok',
    unsubscribeUrl: UNSUBSCRIBE,
    postalAddress,
    logoUrl
  });

const reminder = (postalAddress?: string, logoUrl?: string) =>
  reminderEmail({
    restaurantName: 'Testaurant',
    name: HOSTILE_NAME,
    offers: [{ description: HOSTILE, promoCode: 'BOGOPIZZA' }],
    offerUrl: 'https://test.local/go/tok',
    unsubscribeUrl: UNSUBSCRIBE,
    postalAddress,
    logoUrl
  });

const review = (postalAddress?: string, logoUrl?: string) =>
  reviewRequestEmail({
    restaurantName: 'Testaurant',
    name: HOSTILE_NAME,
    reviewUrl: 'https://g.page/r/test/review',
    unsubscribeUrl: UNSUBSCRIBE,
    postalAddress,
    logoUrl
  });

const broadcast = (
  offer?: Parameters<typeof broadcastEmail>[0]['offer'],
  postalAddress?: string,
  logoUrl?: string
) =>
  broadcastEmail({
    restaurantName: 'Testaurant',
    name: HOSTILE_NAME,
    subject: 'A word from us',
    body: HOSTILE,
    unsubscribeUrl: UNSUBSCRIBE,
    postalAddress,
    logoUrl,
    offer
  });

const birthday = (postalAddress?: string, logoUrl?: string) =>
  birthdayEmail({
    restaurantName: 'Testaurant',
    name: HOSTILE_NAME,
    offerDescription: HOSTILE,
    promoCode: 'BDAYTREAT',
    offerUrl: 'https://test.local/go/tok',
    unsubscribeUrl: UNSUBSCRIBE,
    postalAddress,
    logoUrl
  });

/**
 * Every template a guest can receive, each built with an optional address and
 * an optional logo URL. Built with neither by default, so the "no raw `<img`"
 * assertion below stays a clean proof that the hostile payload is inert.
 */
const GUEST_TEMPLATES: [string, (postalAddress?: string, logoUrl?: string) => EmailMessage][] = [
  ['welcome offer', welcome],
  ['reminder', reminder],
  ['review request', review],
  ['birthday', birthday],
  ['broadcast', (postalAddress, logoUrl) => broadcast(undefined, postalAddress, logoUrl)]
];

describe('escapeHtml', () => {
  it('neutralises every character that could break out of text', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('escapes ampersands first, so entities are not double-encoded into nonsense', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });
});

describe.each(GUEST_TEMPLATES)('%s email', (_name, build) => {
  it('never emits guest- or owner-supplied markup raw', () => {
    const { html } = build();
    // What matters is that the payload cannot open a tag or close an
    // attribute. The substring `onerror=` survives escaping — neither
    // character is HTML-special — but sitting in a text node it is inert.
    expect(html).not.toContain(HOSTILE);
    expect(html).not.toContain(HOSTILE_NAME);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&quot;alert(1)&quot;');
  });

  it('carries the unsubscribe link in both the HTML and the plain text', () => {
    // Required by the sending policy, and by every inbox provider worth
    // reaching — a missing one is a deliverability problem, not a cosmetic one.
    const { html, text } = build();
    expect(html).toContain(UNSUBSCRIBE);
    expect(text).toContain(UNSUBSCRIBE);
  });

  it('has a non-empty subject and both bodies', () => {
    const { subject, html, text } = build();
    expect(subject.length).toBeGreaterThan(0);
    expect(html.length).toBeGreaterThan(0);
    expect(text.length).toBeGreaterThan(0);
  });
});

describe('the compliance footer', () => {
  // CAN-SPAM wants the advertiser's postal address on every commercial message,
  // and for a restaurant's offer the advertiser is the restaurant — not us.
  const ADDRESS = '12 Harbour Row, Portland, ME 04101';

  it.each(GUEST_TEMPLATES)('%s carries the restaurant’s own address', (_name, build) => {
    const { html, text } = build(ADDRESS);
    expect(html).toContain(ADDRESS);
    expect(text).toContain(ADDRESS);
    expect(html).not.toContain(COMPANY_ADDRESS);
    expect(text).not.toContain(COMPANY_ADDRESS);
  });

  it.each(GUEST_TEMPLATES)('%s falls back to ours when the restaurant has none', (_name, build) => {
    // Restaurants provisioned before the address existed still send, and the
    // demo restaurant is fictional — its mail really is CustomersFly's own.
    const { html, text } = build();
    expect(html).toContain(COMPANY_ADDRESS);
    expect(text).toContain(COMPANY_ADDRESS);
  });

  it('treats a blank address as none rather than printing an empty line', () => {
    // The form stores '' as null, but nothing stops a direct write. `||`
    // rather than `??` is what makes this hold.
    const { html, text } = welcome('');
    expect(html).toContain(COMPANY_ADDRESS);
    expect(text).toContain(COMPANY_ADDRESS);
  });

  it('escapes the address, which is free text an admin typed', () => {
    // Ampersands are ordinary in a street address ("Smith & Sons Building").
    const { html } = welcome('1 Smith & Sons Building <Suite 2>');
    expect(html).toContain('1 Smith &amp; Sons Building &lt;Suite 2&gt;');
    expect(html).not.toContain('<Suite 2>');
  });

  it('keeps our address on platform mail, which no restaurant advertises', () => {
    // Sign-in codes go to owners and admins on our own behalf. The template
    // takes no address at all, and this is the assertion that says so on
    // purpose rather than by omission.
    const { html } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(html).toContain(COMPANY_ADDRESS);
  });
});

describe('the restaurant logo', () => {
  it.each(GUEST_TEMPLATES)(
    '%s shows it, named for the restaurant, when there is one',
    (_n, build) => {
      const { html, text } = build(undefined, LOGO);
      expect(html).toContain(`<img src="${LOGO}"`);
      // With images blocked, the alt text is what stands in the masthead.
      expect(html).toContain('alt="Testaurant"');
      // Exactly one image — the logo. The hostile name is still text.
      expect(html.split('<img').length - 1).toBe(1);
      expect(html).toContain('&lt;img');
      // The plain-text part carries no image.
      expect(text).not.toContain('/logos/');
    }
  );

  it.each(GUEST_TEMPLATES)('%s falls back to a monogram, not an image', (_n, build) => {
    const { html } = build();
    expect(html).not.toContain('<img');
    expect(html).toContain(monogram('Testaurant'));
  });

  it('escapes the URL, which came out of a database column', () => {
    const { html } = welcome(undefined, 'https://test.local/x.png" onerror="alert(1)');
    expect(html).not.toContain('" onerror="');
    expect(html).toContain('&quot; onerror=&quot;');
  });

  it('always prints the name under the mark, since images are blocked by default', () => {
    const { html } = welcome(undefined, LOGO);
    expect(html).toContain('>Testaurant</div>');
  });

  it('fits the mark to a box without distorting it', () => {
    // A fixed height with a capped width squashed any wordmark wider than
    // about 3:1, because email has no `object-fit`. Both dimensions auto with
    // both maxima is what CSS resolves aspect-preserving.
    const img = welcome(undefined, LOGO).html.match(/<img [^>]*>/)?.[0] ?? '';
    expect(img).toContain('width:auto;height:auto;max-width:240px;max-height:64px');
    expect(img).not.toMatch(/style="[^"]*;height:64px/);
    // Outlook ignores max-*; the attribute is its ratio-keeping fallback.
    expect(img).toContain('height="64"');
  });

  it('takes the monogram from the first letter or digit, whatever comes first', () => {
    expect(monogramLetter('Testaurant')).toBe('T');
    expect(monogramLetter('  the fork')).toBe('T');
    expect(monogramLetter('élan')).toBe('É');
    expect(monogramLetter('"Quoted" Grill')).toBe('Q');
    expect(monogramLetter('99 Ranch')).toBe('9');
    expect(monogramLetter('')).toBe('•');
    expect(monogramLetter('!!!')).toBe('•');
  });
});

describe('platform mail', () => {
  it('is the wordmark alone — no logo, no monogram, no "Powered by"', () => {
    // A "C" badge would read as a restaurant with no logo, and CustomersFly
    // powering CustomersFly is not a line worth printing.
    const { html } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(html).not.toContain('<img');
    expect(html).not.toContain(monogram('CustomersFly'));
    expect(html).not.toContain('Powered by');
    expect(html).not.toContain('on behalf of');
    expect(html).toContain('>CustomersFly</div>');
  });

  it('while every restaurant email says who powers it', () => {
    for (const [, build] of GUEST_TEMPLATES) {
      expect(build().html).toContain('Powered by');
    }
  });
});

describe('offer-bearing emails', () => {
  it('show the promo code and the tracked ordering link', () => {
    for (const build of [welcome, reminder]) {
      const { html, text } = build();
      expect(html).toContain('BOGOPIZZA');
      expect(text).toContain('BOGOPIZZA');
      expect(html).toContain('https://test.local/go/tok');
      expect(text).toContain('Order here: https://test.local/go/tok');
    }
    const b = birthday();
    expect(b.html).toContain('BDAYTREAT');
    expect(b.text).toContain('BDAYTREAT');
  });

  it('omit the code block entirely when the campaign has none', () => {
    const { html, text } = welcomeOfferEmail({
      restaurantName: 'Testaurant',
      name: 'Alice',
      offers: [{ description: 'A free starter', promoCode: null }],
      offerUrl: 'https://test.local/go/tok',
      unsubscribeUrl: UNSUBSCRIBE
    });
    expect(html).not.toContain('Use code at checkout');
    expect(text).not.toContain('Use code at checkout');
    // The link is still the message.
    expect(html).toContain('https://test.local/go/tok');
  });

  it('word the button for the doors the restaurant has', () => {
    // The online wording is byte-for-byte what every message said before the
    // in-store door existed, so an online restaurant's mail is unchanged —
    // and a missing mode reads as online for the same reason.
    const base = {
      restaurantName: 'Testaurant',
      name: 'Alice',
      offerUrl: 'https://test.local/go/tok',
      unsubscribeUrl: UNSUBSCRIBE
    };
    // The welcome and its reminder take a *set* of gifts and the birthday one
    // present, so each is wrapped to a common single-gift signature — the same
    // wording has to come out of all three.
    const builders = [
      (extra: { redemption?: string }) =>
        welcomeOfferEmail({
          ...base,
          ...extra,
          offers: [{ description: 'A free starter', promoCode: 'BOGOPIZZA' }]
        }),
      (extra: { redemption?: string }) =>
        reminderEmail({
          ...base,
          ...extra,
          offers: [{ description: 'A free starter', promoCode: 'BOGOPIZZA' }]
        }),
      (extra: { redemption?: string }) =>
        birthdayEmail({
          ...base,
          ...extra,
          offerDescription: 'A free starter',
          promoCode: 'BOGOPIZZA'
        })
    ];
    for (const build of builders) {
      const online = build({ redemption: 'online' });
      expect(online.html).toContain('Order now');
      expect(online.html).toContain('enter the code at checkout');
      expect(online.text).toContain('Order here: https://test.local/go/tok');
      expect(build({})).toEqual(online);

      const counter = build({ redemption: 'in-store' });
      expect(counter.html).not.toContain('Order now');
      expect(counter.html).toContain('show your');
      expect(counter.html).toContain('member of staff');
      expect(counter.text).toContain('https://test.local/go/tok');
      expect(counter.text).toContain('BOGOPIZZA');

      const both = build({ redemption: 'both' });
      expect(both.html).toContain('order online');
      expect(both.html).toContain('show it to staff');
      expect(both.html).not.toContain('Order now');
      expect(both.text).toContain('https://test.local/go/tok');
    }

    // The broadcast carries the mode on its offer.
    const counter = broadcastEmail({
      restaurantName: 'Testaurant',
      name: 'Alice',
      subject: 'Hi',
      body: 'Hello.',
      unsubscribeUrl: UNSUBSCRIBE,
      offer: {
        description: 'A free starter',
        promoCode: null,
        url: 'https://test.local/go/tok',
        redemption: 'in-store'
      }
    });
    expect(counter.html).not.toContain('Order now');
    expect(counter.html).toContain('Show my offer');
  });

  it('carry no expiry date — validity lives in the offer text itself', () => {
    for (const build of [welcome, reminder, birthday]) {
      const { html, text } = build();
      expect(html).not.toContain('Valid until');
      expect(text).not.toContain('Valid until');
    }
  });
});

describe('reminder email', () => {
  it('does not call the offer a welcome gift, since broadcasts issue offers too', () => {
    // The copy was wrong once: every unredeemed broadcast offer got a day-four
    // nudge describing itself as a welcome gift.
    const { html, text } = reminder();
    expect(html.toLowerCase()).not.toContain('welcome gift');
    expect(text.toLowerCase()).not.toContain('welcome gift');
  });
});

describe('broadcast email', () => {
  it('renders the owner’s line breaks as paragraphs without letting markup through', () => {
    const { html } = broadcastEmail({
      restaurantName: 'Testaurant',
      name: 'Alice',
      subject: 'Hi',
      body: 'First line.\n\n<b>Second</b> line.',
      unsubscribeUrl: UNSUBSCRIBE
    });
    expect(html).toContain('First line.');
    expect(html).toContain('&lt;b&gt;Second&lt;/b&gt;');
    expect(html).not.toContain('<b>Second</b>');
  });

  it('omits the offer block entirely for an announcement', () => {
    const { html } = broadcast();
    expect(html).not.toContain('Order now');
  });

  it('includes the offer block when one is attached', () => {
    const { html, text } = broadcast({
      description: 'A free starter',
      promoCode: 'STARTER',
      url: 'https://test.local/go/tok'
    });
    expect(html).toContain('STARTER');
    expect(html).toContain('A free starter');
    expect(html).toContain('Order now');
    expect(text).toContain('STARTER');
  });

  it('uses the owner’s own subject rather than inventing one', () => {
    expect(broadcast().subject).toBe('A word from us');
  });
});

describe('job health email', () => {
  const down = () =>
    jobHealthEmail({
      kind: 'down',
      label: 'the hourly message sequence',
      lastSuccessAt: EXPIRES,
      ageSeconds: 3 * 3600,
      consequence: 'Reminders and review requests are not going out.'
    });

  it('says which job, when it last ran, and what has stopped', () => {
    const { subject, html, text } = down();
    expect(subject).toContain('stopped running');
    for (const body of [html, text]) {
      expect(body).toContain('the hourly message sequence');
      expect(body).toContain('3 hours');
      expect(body).toContain('Reminders and review requests are not going out.');
    }
  });

  it('names the things worth checking, since the reader is mid-incident', () => {
    // The alert is useless if it only says something broke. These three are
    // the actual causes: an undeployed worker, a detached schedule, a secret
    // that drifted between the two Workers.
    const { html, text } = down();
    for (const body of [html, text]) {
      expect(body).toContain('customersfly-cron');
      expect(body).toContain('CRON_SECRET');
    }
  });

  it('reports a recovery as its own message, not a second alarm', () => {
    const { subject, html, text } = jobHealthEmail({
      kind: 'recovered',
      label: 'the broadcast drain',
      lastSuccessAt: EXPIRES,
      ageSeconds: 90 * 60,
      consequence: 'Any broadcast in progress has stalled part-way through its list.'
    });
    expect(subject).toContain('running again');
    expect(subject).not.toContain('stopped');
    for (const body of [html, text]) {
      expect(body).toContain('1 hour');
      // The gap is not replayed — saying so is what stops someone waiting for
      // the missed sends to arrive.
      expect(body.toLowerCase()).toContain('skipped');
    }
  });

  it('keeps our own address, since no restaurant is advertising here', () => {
    expect(down().html).toContain(COMPANY_ADDRESS);
  });
});

describe('lead notification email', () => {
  const lead = (phone: string | null) =>
    leadNotificationEmail({
      name: 'Dana',
      email: 'dana@restaurant.test',
      phone,
      createdAt: new Date('2026-08-01T12:00:00Z')
    });

  it('carries the lead details, with the phone dialable from the inbox', () => {
    const { subject, html, text } = lead('+12125552368');
    expect(subject).toContain('Dana');
    expect(html).toContain('mailto:dana@restaurant.test');
    expect(html).toContain('tel:+12125552368');
    expect(text).toContain('Phone: +12125552368');
  });

  it('omits the phone row entirely when the lead predates collection', () => {
    // A dash or "unknown" would read as a data problem to chase; the row was
    // simply captured before phones were stored.
    const { html, text } = lead(null);
    expect(html).not.toContain('Phone');
    expect(text).not.toContain('Phone');
  });
});

describe('contact message email', () => {
  const contact = (over: Partial<Parameters<typeof contactMessageEmail>[0]> = {}) =>
    contactMessageEmail({
      name: 'Dana Marsh',
      email: 'dana@restaurant.test',
      restaurant: 'The Oak Room',
      phone: '+12125552368',
      message: 'First line.\nSecond line.',
      ...over
    });

  it('names the restaurant in the subject and keeps the message line breaks', () => {
    const { subject, html, text } = contact();
    expect(subject).toBe('Contact form: Dana Marsh — The Oak Room');
    expect(html).toContain('First line.<br />Second line.');
    expect(text).toContain('First line.\nSecond line.');
    expect(html).toContain('mailto:dana@restaurant.test');
    expect(html).toContain('tel:+12125552368');
  });

  it('omits the rows the form left blank rather than printing them empty', () => {
    const { subject, html, text } = contact({ restaurant: null, phone: null });
    expect(subject).toBe('Contact form: Dana Marsh');
    expect(html).not.toContain('Restaurant');
    expect(html).not.toContain('tel:');
    expect(text).not.toContain('Phone:');
  });

  it('escapes what a stranger typed — it is the one template built from hostile input', () => {
    const { html } = contact({ name: HOSTILE_NAME, message: HOSTILE, restaurant: HOSTILE });
    expect(html).not.toContain('<img');
    expect(html).toContain(escapeHtml(HOSTILE));
  });
});

describe('confirm resubscribe email', () => {
  const RESUBSCRIBE = 'https://test.local/resubscribe?token=abc';
  const confirm = (postalAddress?: string) =>
    confirmResubscribeEmail({
      restaurantName: 'Testaurant',
      resubscribeUrl: RESUBSCRIBE,
      postalAddress
    });

  it('carries the confirmation link in both bodies', () => {
    // The link is the entire message — nothing else can clear the opt-out.
    const { html, text } = confirm();
    expect(html).toContain(RESUBSCRIBE);
    expect(text).toContain(RESUBSCRIBE);
  });

  it('is the one guest email with no unsubscribe link, deliberately', () => {
    // It is excluded from GUEST_TEMPLATES above for this reason: the reader is
    // already unsubscribed, so offering to unsubscribe them is circular. This
    // asserts the exclusion rather than leaving it to look like an oversight.
    const { html, text, listUnsubscribeUrl } = confirm();
    expect(html).not.toContain('/unsubscribe');
    expect(text).not.toContain('/unsubscribe');
    expect(listUnsubscribeUrl).toBeUndefined();
  });

  it('still carries the advertiser’s postal address', () => {
    expect(confirm('12 Harbour Row, Portland, ME 04101').html).toContain('12 Harbour Row');
    expect(confirm().html).toContain(COMPANY_ADDRESS);
  });

  it('tells a recipient who did not ask that ignoring it changes nothing', () => {
    // Someone else can type your address into the form. The copy has to work
    // for that reader too, or the email reads as a subscription they must act
    // to stop.
    const { html, text } = confirm();
    for (const body of [html, text]) {
      expect(body.toLowerCase()).toContain('ignore this email');
      expect(body.toLowerCase()).toContain('stay unsubscribed');
    }
  });

  it('carries no offer, since an opted-out address gets no marketing', () => {
    const { html } = confirm();
    expect(html).not.toContain('Order now');
    expect(html).not.toContain('Use code at checkout');
  });
});

describe('review request email', () => {
  it('links to the restaurant’s review page', () => {
    const { html, text } = review();
    expect(html).toContain('https://g.page/r/test/review');
    expect(text).toContain('https://g.page/r/test/review');
  });
});
