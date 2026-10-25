import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS, CONTACT_EMAIL } from '#lib/constants.js';
import { unsubscribeUrl } from '#lib/guest-links.js';
import { monogramLetter } from '#lib/monogram.js';
import { ORIGIN } from '../../../tests/support/clock';
import { hexContrast } from '../../../tests/support/contrast';
import { PREVIEW_ORIGIN } from '../../../tests/support/sms-fixtures';
import { senderLetterhead, type Sender } from '../messages';
import { logoUrl } from '../uploads';
import { contactMessageEmail } from './templates/contact-message';
import { jobHealthEmail } from './templates/job-health';
import {
  detailRows,
  escapeHtml,
  guestEmail,
  INK,
  monogram,
  PALETTE,
  paragraph
} from './templates/layout';
import { leadNotificationEmail } from './templates/lead-notification';
import { ownerInviteEmail } from './templates/owner-invite';
import { signInOtpEmail } from './templates/sign-in-otp';

/**
 * The layout every email is built from, and CustomersFly's own mail. What each
 * guest message says and links is `messages.spec.ts`'s, as `compose` renders it.
 */

const TEMPLATES = 'src/lib/server/email/templates';
const UNSUBSCRIBE_URL = unsubscribeUrl(ORIGIN, 'unsub-token-1');

const restaurant: Sender = {
  name: 'Testaurant',
  slug: 'testaurant',
  logoKey: null,
  accent: null,
  contactEmail: 'hello@testaurant.example',
  address: '1 High Street, Testville',
  redemption: 'online',
  orderingUrl: 'https://order.testaurant.example',
  orderingPhone: null,
  googleReviewUrl: null
};

const parts = {
  subject: 'Hello',
  preheader: 'Hello',
  contentHtml: paragraph('Hello'),
  text: 'Hello'
};

/** A guest email from `restaurant` as `compose` letterheads it, on `origin`. */
const guestMail = (from: Partial<Sender> = {}, origin = ORIGIN) =>
  guestEmail(
    { ...senderLetterhead({ ...restaurant, ...from }, origin), unsubscribeUrl: UNSUBSCRIBE_URL },
    parts
  );

describe('the layout helpers', () => {
  it('escape text, ampersands first, and take the caller’s escaped markup as a value', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
    // `paragraph` and a detail row's value are markup, so a link survives; a row's label is text.
    expect(paragraph('<strong>5</strong>')).toMatch(/<p[^>]*><strong>5<\/strong><\/p>/);
    const rows = detailRows([['<Phone>', '<a href="tel:+12125552368">+12125552368</a>']]);
    expect(rows).toContain('&lt;Phone&gt;');
    expect(rows).toContain('<a href="tel:+12125552368">+12125552368</a>');
  });
});

describe('guest mail', () => {
  it('is built through guestEmail and the layout helpers, with no style of its own', () => {
    // AGENTS.md, Email: the shell, the footer and the palette live in layout.ts alone.
    for (const file of readdirSync(TEMPLATES).filter((name) => name !== 'layout.ts')) {
      const source = readFileSync(`${TEMPLATES}/${file}`, 'utf8');
      expect(source, file).not.toMatch(/style=|<style/);
      if (file !== 'guest.ts') expect(source, file).toContain('platformShell(');
    }
    const guest = readFileSync(`${TEMPLATES}/guest.ts`, 'utf8');
    const templates = guest.match(/^export function /gm) ?? [];
    expect(templates.length).toBeGreaterThan(0);
    expect(guest.match(/return guestEmail\(/g)).toHaveLength(templates.length);
  });

  it('closes with the unsubscribe link and the advertiser’s postal address, ours when it has none', () => {
    // CAN-SPAM, added by bb3617d8: for a restaurant's offer, the advertiser is the restaurant.
    const { html, text, listUnsubscribeUrl } = guestMail();
    expect(listUnsubscribeUrl).toBe(UNSUBSCRIBE_URL);
    expect(html).toContain(`href="${escapeHtml(UNSUBSCRIBE_URL)}"`);
    expect(html).toMatch(/>Unsubscribe<\/a>/);
    expect(text).toContain(`Unsubscribe: ${UNSUBSCRIBE_URL}`);
    for (const body of [html, text]) {
      expect(body).toContain('because you joined the Testaurant VIP list');
      expect(body).toContain('on behalf of Testaurant');
      expect(body).toContain('1 High Street, Testville');
      expect(body).not.toContain(COMPANY_ADDRESS);
    }
    for (const address of [null, '']) {
      const fallback = guestMail({ address });
      expect(fallback.html, String(address)).toContain(COMPANY_ADDRESS);
      expect(fallback.text, String(address)).toContain(COMPANY_ADDRESS);
    }
  });

  it('loads the logo from logoUrl on the request origin, else a monogram, and prints the name', () => {
    // 5fdbf128: by slug, not by object key, because a replaced upload's object
    // is deleted and sent mail outlives it.
    const from = { logoKey: 'logos/abc.png' };
    const withLogo = guestMail(from, PREVIEW_ORIGIN);
    expect(withLogo.html).toContain(`src="${logoUrl(PREVIEW_ORIGIN, { ...restaurant, ...from })}"`);
    expect(withLogo.html).not.toContain('abc.png');
    expect(withLogo.html.match(/<img /g)).toHaveLength(1);
    // Images are blocked by default: the name is printed under the logo, so its alt stays empty.
    expect(withLogo.html).toMatch(/<img [^>]*alt=""/);
    expect(withLogo.text).not.toContain('/logo');

    const without = guestMail();
    expect(without.html).not.toContain('<img');
    expect(without.html).toContain(monogram('Testaurant'));
    for (const { html } of [withLogo, without]) expect(html).toMatch(/>Testaurant<\/div>/);
  });

  it('keeps the shell’s invariants: a hidden preheader, a 520px Outlook frame, light only, a capped logo', () => {
    /** The declarations of an element's inline style, by property. */
    const declarations = (element: string) =>
      Object.fromEntries(
        (element.match(/style="([^"]*)"/)?.[1] ?? '')
          .split(';')
          .filter(Boolean)
          .map((declaration) => declaration.split(':').map((part) => part.trim()))
      );
    const preheader = 'Your gift is inside';
    const { html } = guestEmail(
      {
        ...senderLetterhead({ ...restaurant, logoKey: 'logos/abc.png' }, ORIGIN),
        unsubscribeUrl: UNSUBSCRIBE_URL
      },
      { ...parts, preheader }
    );

    // The preheader is the inbox snippet only: shown, it and its padding entities
    // would print at the top of every email.
    const hidden = declarations(html.match(new RegExp(`<div [^>]*>${preheader}`))?.[0] ?? '');
    expect(hidden).toMatchObject({ display: 'none', 'mso-hide': 'all', 'max-height': '0' });

    // Outlook's Word engine ignores max-width, so a conditional table holds the card at 520px.
    expect(html).toMatch(/<!--\[if mso\]><table [^>]*width="520"/);

    // docs/decisions.md, "Mail declares `color-scheme: light`".
    expect(html).toMatch(/<meta name="color-scheme" content="light"/);
    expect(html).toMatch(/<meta name="supported-color-schemes" content="light"/);

    // Both maxima with both dimensions auto keeps the ratio; `height` is Outlook's fallback.
    const logo = html.match(/<img [^>]*>/)?.[0] ?? '';
    expect(logo).toMatch(/\sheight="64"/);
    expect(declarations(logo)).toMatchObject({
      width: 'auto',
      height: 'auto',
      'max-width': '240px',
      'max-height': '64px'
    });
  });
});

describe('platform mail', () => {
  it('wears the wordmark and the lamp, never a restaurant’s mark or ink, and prints our address', () => {
    const otp = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    const alarm = jobHealthEmail({
      kind: 'down',
      label: 'the hourly message sequence',
      lastSuccessAt: new Date('2026-07-29T03:59:59.999Z'),
      ageSeconds: 3600,
      consequence: 'Reminders are not going out.'
    });
    for (const { html } of [otp, alarm]) {
      expect(html).toMatch(/>CustomersFly<\/td>/);
      expect(html).not.toContain('<img');
      expect(html).not.toContain(monogram('CustomersFly'));
      expect(html).not.toContain('on behalf of');
      expect(html).toContain(COMPANY_ADDRESS);
      for (const ink of Object.values(INK)) expect(html).not.toContain(ink.fill);
    }
    expect(alarm.html).toContain(PALETTE.amber);
    // The sender is send-only, so a reply to the owner invite has to reach a person.
    const invite = ownerInviteEmail({
      name: 'Rosa Almeida',
      restaurantName: 'Bella Vista Kitchen',
      loginUrl: `${ORIGIN}/login`
    });
    expect(invite.replyTo).toBe(CONTACT_EMAIL);
  });
});

describe('the internal alerts', () => {
  const contact = (over: Partial<Parameters<typeof contactMessageEmail>[0]> = {}) =>
    contactMessageEmail({
      name: 'Dana Marsh',
      email: 'dana@restaurant.test',
      restaurant: 'The Oak Room',
      phone: '+12125552368',
      message: 'First line.\nSecond line.',
      ...over
    });

  it('escape what a stranger typed into the contact form', () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const { html } = contact({
      name: '<img/src=x/onerror="alert(1)">',
      message: hostile,
      restaurant: hostile
    });
    expect(html).not.toContain('<img');
    expect(html).toContain(escapeHtml(hostile));
  });

  it('carry what the sender gave, dialable from the inbox, and leave out what they left blank', () => {
    // A dash or "unknown" in an empty row would read as a data problem to chase.
    const lead = (phone: string | null) =>
      leadNotificationEmail({
        name: 'Dana',
        email: 'dana@restaurant.test',
        phone,
        createdAt: new Date('2026-08-01T12:00:00Z')
      });
    expect(lead('+12125552368').html).toContain('mailto:dana@restaurant.test');
    expect(lead('+12125552368').html).toContain('tel:+12125552368');
    expect(lead(null).html + lead(null).text).not.toContain('Phone');

    const full = contact();
    expect(full.subject).toBe('Contact form: Dana Marsh (The Oak Room)');
    expect(full.html).toContain('First line.<br />Second line.');
    expect(full.text).toContain('First line.\nSecond line.');
    const blank = contact({ restaurant: null, phone: null });
    expect(blank.subject).toBe('Contact form: Dana Marsh');
    expect(blank.html).not.toContain('Restaurant');
    expect(blank.html).not.toContain('tel:');
    expect(blank.text).not.toContain('Phone:');
  });
});

describe('monogramLetter', () => {
  it('takes the first letter or digit, upper-cased, and a bullet when there is none', () => {
    const names = ['  the fork', '"Quoted" Grill', 'élan', '99 Ranch', '!!!', ''];
    expect(names.map(monogramLetter)).toEqual(['T', 'Q', 'É', '9', '•', '•']);
  });
});

describe('INK', () => {
  it('keeps every restaurant ink readable against the text printed on it', () => {
    for (const [key, { fill, onFill }] of Object.entries(INK)) {
      expect(fill, key).toMatch(/^#[0-9a-f]{6}$/);
      expect(onFill, key).toMatch(/^#[0-9a-f]{6}$/);
      expect(hexContrast(fill, onFill), key).toBeGreaterThanOrEqual(4.5);
    }
  });
});
