import { describe, expect, it } from 'vitest';
import { COMPANY_ADDRESS } from '$lib/constants';
import { monogramLetter } from '$lib/monogram';
import { contactMessageEmail } from './templates/contact-message';
import { jobHealthEmail } from './templates/job-health';
import { INK, PALETTE, escapeHtml, monogram } from './templates/layout';
import { leadNotificationEmail } from './templates/lead-notification';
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
  it('is the wordmark alone — no logo, no monogram, no "Powered by"', () => {
    const { html } = signInOtpEmail({ otp: '123456', expiresMinutes: 10 });
    expect(html).not.toContain('<img');
    expect(html).not.toContain(monogram('CustomersFly'));
    expect(html).not.toContain('Powered by');
    expect(html).not.toContain('on behalf of');
    expect(html).toContain('>CustomersFly</div>');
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
