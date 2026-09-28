import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS, CONTACT_EMAIL } from '$lib/constants';
import { monogramLetter } from '$lib/monogram';
import { contactMessageEmail } from './templates/contact-message';
import { jobHealthEmail } from './templates/job-health';
import { INK, PALETTE, escapeHtml, monogram } from './templates/layout';
import { leadNotificationEmail } from './templates/lead-notification';
import { ownerInviteEmail } from './templates/owner-invite';
import { signInOtpEmail } from './templates/sign-in-otp';

/**
 * The layout's building blocks and CustomersFly's own mail. Every guest email
 * is checked as `compose` renders it, in `messages.spec.ts`.
 */

const LAST_SUCCESS = new Date('2026-07-29T03:59:59.999Z');
const HOSTILE = '<img src=x onerror="alert(1)">';
const HOSTILE_NAME = '<img/src=x/onerror="alert(1)">';

describe('escapeHtml', () => {
  it('neutralises every character that could break out of text', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('escapes ampersands first, so entities are not double-encoded into nonsense', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });
});

describe('the compliance footer', () => {
  it('keeps our address on platform mail, which no restaurant advertises', () => {
    const { html } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(html).toContain(COMPANY_ADDRESS);
  });
});

describe('monogramLetter', () => {
  it('takes the first letter or digit, whatever comes first', () => {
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
  it('is the wordmark pill alone — no logo, no monogram, no "on behalf of"', () => {
    const { html } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(html).not.toContain('<img');
    expect(html).not.toContain(monogram('CustomersFly'));
    expect(html).not.toContain('on behalf of');
    expect(html).toMatch(/border-radius:9999px;background:#241e1a;[^>]*>CustomersFly<\/td>/);
  });

  it('labels the code in the text body, which has no caps label to lean on', () => {
    const { text } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(text).toContain('Sign-in code: 123456');
    expect(text).toContain('Nobody can get in without the code.');
  });

  it('sends replies to the owner invite to a person, since the sender is send-only', () => {
    const invite = ownerInviteEmail({
      name: 'Rosa Almeida',
      restaurantName: 'Bella Vista Kitchen',
      loginUrl: 'https://customersfly.com/login'
    });
    expect(invite.replyTo).toBe(CONTACT_EMAIL);
    expect(invite.text).toContain('Reply to this email');
  });
});

describe('the shell', () => {
  const otp = (origin?: string) => signInOtpEmail({ otp: '123456', expiresMinutes: 10, origin });

  it('names the email by its subject, in a language-tagged article webmail cannot strip', () => {
    const { html, subject } = otp();
    expect(html).toContain(`<title>${subject}</title>`);
    expect(html).toContain(
      `<div role="article" aria-roledescription="email" aria-label="${subject}" lang="en" dir="ltr">`
    );
  });

  it('loads Rubik from the request origin, as the logo is, with a sans for Outlook', () => {
    const html = otp('https://pr-12.example.workers.dev').html;
    expect(html).toContain("url('https://pr-12.example.workers.dev/fonts/rubik-latin-wght.woff2')");
    expect(html).toContain("mso-font-alt:'Segoe UI'");
    expect(html).toContain('<!--[if mso]><style>');
  });

  it('declares no webfont without an origin, or with one that is not a plain origin', () => {
    expect(otp().html).not.toContain('@font-face');
    expect(otp("https://x.test/');}body{").html).not.toContain('@font-face');
  });

  it('hides the preheader in every client and pads it so the masthead stays out of the snippet', () => {
    const { html } = otp();
    expect(html).toMatch(/<div style="display:none;[^"]*mso-hide:all;[^"]*">123456 · expires/);
    expect(html).toContain('&#8199;&#65279;&#847;'.repeat(90));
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
