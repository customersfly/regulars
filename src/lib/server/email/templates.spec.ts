import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS } from '$lib/constants';
import type { EmailMessage } from './resend';
import { birthdayEmail } from './templates/birthday';
import { broadcastEmail } from './templates/broadcast';
import { confirmResubscribeEmail } from './templates/confirm-resubscribe';
import { jobHealthEmail } from './templates/job-health';
import { monogramLetter } from '$lib/monogram';
import { INK, PALETTE, escapeHtml, monogram } from './templates/layout';
import { contactMessageEmail } from './templates/contact-message';
import { leadNotificationEmail } from './templates/lead-notification';
import { reminderEmail } from './templates/reminder';
import { reviewRequestEmail } from './templates/review-request';
import { signInOtpEmail } from './templates/sign-in-otp';
import { welcomeOfferEmail } from './templates/welcome-offer';

const LAST_SUCCESS = new Date('2026-07-29T03:59:59.999Z');

const HOSTILE = '<img src=x onerror="alert(1)">';
// No whitespace: greetings take the first word of the name, and a payload that
// splits at a space would be truncated before it met the escaper.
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

/** Every template a guest can receive. Built logo-less by default so the "no raw `<img`" proof stays clean. */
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
    // `onerror=` survives escaping (neither character is HTML-special) but is inert in a text node.
    expect(html).not.toContain(HOSTILE);
    expect(html).not.toContain(HOSTILE_NAME);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&quot;alert(1)&quot;');
  });

  it('carries the unsubscribe link in both the HTML and the plain text', () => {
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
  // CAN-SPAM: the advertiser's postal address, and for a restaurant's offer that is the restaurant.
  const ADDRESS = '12 Harbour Row, Portland, ME 04101';

  it.each(GUEST_TEMPLATES)('%s carries the restaurant’s own address', (_name, build) => {
    const { html, text } = build(ADDRESS);
    expect(html).toContain(ADDRESS);
    expect(text).toContain(ADDRESS);
    expect(html).not.toContain(COMPANY_ADDRESS);
    expect(text).not.toContain(COMPANY_ADDRESS);
  });

  it.each(GUEST_TEMPLATES)('%s falls back to ours when the restaurant has none', (_name, build) => {
    const { html, text } = build();
    expect(html).toContain(COMPANY_ADDRESS);
    expect(text).toContain(COMPANY_ADDRESS);
  });

  it('treats a blank address as none rather than printing an empty line', () => {
    // `||` rather than `??` is what makes this hold.
    const { html, text } = welcome('');
    expect(html).toContain(COMPANY_ADDRESS);
    expect(text).toContain(COMPANY_ADDRESS);
  });

  it('escapes the address, which is free text an admin typed', () => {
    const { html } = welcome('1 Smith & Sons Building <Suite 2>');
    expect(html).toContain('1 Smith &amp; Sons Building &lt;Suite 2&gt;');
    expect(html).not.toContain('<Suite 2>');
  });

  it('keeps our address on platform mail, which no restaurant advertises', () => {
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
      expect(html).toContain('alt="Testaurant"');
      // Exactly one image, the logo; the hostile name is still text.
      expect(html.split('<img').length - 1).toBe(1);
      expect(html).toContain('&lt;img');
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
    // Email has no `object-fit`; both dimensions auto with both maxima is what keeps the ratio.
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

describe('the restaurant ink', () => {
  const inked = (accent?: string | null) =>
    welcomeOfferEmail({
      restaurantName: 'Testaurant',
      name: 'Sam',
      offers: [{ description: 'A free side', promoCode: 'FREESIDE' }],
      offerUrl: 'https://test.local/go/tok',
      unsubscribeUrl: UNSUBSCRIBE,
      accent
    }).html;

  /** WCAG contrast between two of the table's hexes, so drift shows up as lost legibility. */
  const contrast = (a: string, b: string) => {
    const luminance = (hex: string) => {
      const channels = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (lighter + 0.05) / (darker + 0.05);
  };

  it('fills the masthead disc, the rule, the ticket tab and the button with the stored accent', () => {
    const html = inked('terracotta');
    expect(html.split(`background:${INK.terracotta.fill}`).length - 1).toBe(4);
    expect(html).toContain(`color:${INK.terracotta.onFill}`);
    // The house amber is nowhere near a restaurant that chose its own ink.
    expect(html).not.toContain(INK.amber.fill);
  });

  it('falls back to the house amber when the restaurant has not chosen one', () => {
    // A key this list does not know is the same as no key: never a free colour.
    for (const accent of [undefined, null, 'chartreuse']) {
      expect(inked(accent)).toContain(`background:${INK.amber.fill}`);
    }
  });

  it('gives CustomersFly its own mail charcoal, and the lamp for its one button', () => {
    const { html } = jobHealthEmail({
      kind: 'down',
      label: 'the hourly message sequence',
      lastSuccessAt: LAST_SUCCESS,
      ageSeconds: 3600,
      consequence: 'Reminders are not going out.'
    });
    expect(html).toContain(`background:${PALETTE.ink}`);
    expect(html).toContain(`background:${PALETTE.amber}`);
    expect(html).toContain(`color:${PALETTE.onAmber}`);
    // No restaurant's ink reaches platform mail.
    expect(html).not.toContain(INK.terracotta.fill);
  });

  it('keeps every ink readable against the text printed on it', () => {
    for (const [key, { fill, onFill }] of Object.entries(INK)) {
      expect(fill, key).toMatch(/^#[0-9a-f]{6}$/);
      expect(onFill, key).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(fill, onFill), key).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('platform mail', () => {
  it('is the wordmark alone — no logo, no monogram, no "Powered by"', () => {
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
    expect(html).toContain('https://test.local/go/tok');
  });

  it('word the button for the doors the restaurant has', () => {
    // A missing mode reads as online.
    const base = {
      restaurantName: 'Testaurant',
      name: 'Alice',
      offerUrl: 'https://test.local/go/tok',
      unsubscribeUrl: UNSUBSCRIBE
    };
    // Each wrapped to a common single-gift signature; the same wording must come out of all three.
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
      lastSuccessAt: LAST_SUCCESS,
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
    // The three actual causes: an undeployed worker, a detached schedule, a drifted secret.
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
      lastSuccessAt: LAST_SUCCESS,
      ageSeconds: 90 * 60,
      consequence: 'Any broadcast in progress has stalled part-way through its list.'
    });
    expect(subject).toContain('running again');
    expect(subject).not.toContain('stopped');
    for (const body of [html, text]) {
      expect(body).toContain('1 hour');
      // The gap is not replayed, and the mail must say so.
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
    // A dash or "unknown" would read as a data problem to chase.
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
    expect(subject).toBe('Contact form: Dana Marsh (The Oak Room)');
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
    const { html, text } = confirm();
    expect(html).toContain(RESUBSCRIBE);
    expect(text).toContain(RESUBSCRIBE);
  });

  it('is the one guest email with no unsubscribe link, deliberately', () => {
    // Excluded from GUEST_TEMPLATES for this reason; asserted so it does not look like an oversight.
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
    // Someone else can type your address into the form.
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
