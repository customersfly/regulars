import { describe, expect, it } from 'vitest';
import { broadcastEmail } from './templates/broadcast';
import { escapeHtml } from './templates/layout';
import { reminderEmail } from './templates/reminder';
import { reviewRequestEmail } from './templates/review-request';
import { welcomeOfferEmail } from './templates/welcome-offer';

const NY = 'America/New_York';
const EXPIRES = new Date('2026-07-29T03:59:59.999Z');

// A guest chooses their own first name at signup, and an owner writes their own
// broadcast body. Both end up inside an HTML email.
const HOSTILE = '<img src=x onerror="alert(1)">';
const UNSUBSCRIBE = 'https://test.local/unsubscribe?token=abc';

const welcome = () =>
  welcomeOfferEmail({
    restaurantName: 'Testaurant',
    firstName: HOSTILE,
    offerDescription: HOSTILE,
    code: 'T-ABC234',
    offerUrl: 'https://test.local/offer/tok',
    expiresAt: EXPIRES,
    timeZone: NY,
    unsubscribeUrl: UNSUBSCRIBE
  });

const reminder = () =>
  reminderEmail({
    restaurantName: 'Testaurant',
    firstName: HOSTILE,
    offerDescription: HOSTILE,
    code: 'T-ABC234',
    offerUrl: 'https://test.local/offer/tok',
    expiresAt: EXPIRES,
    timeZone: NY,
    unsubscribeUrl: UNSUBSCRIBE
  });

const review = () =>
  reviewRequestEmail({
    restaurantName: 'Testaurant',
    firstName: HOSTILE,
    reviewUrl: 'https://g.page/r/test/review',
    unsubscribeUrl: UNSUBSCRIBE
  });

const broadcast = (offer?: Parameters<typeof broadcastEmail>[0]['offer']) =>
  broadcastEmail({
    restaurantName: 'Testaurant',
    firstName: HOSTILE,
    subject: 'A word from us',
    body: HOSTILE,
    unsubscribeUrl: UNSUBSCRIBE,
    offer
  });

describe('escapeHtml', () => {
  it('neutralises every character that could break out of text', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('escapes ampersands first, so entities are not double-encoded into nonsense', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });
});

describe.each([
  ['welcome offer', welcome],
  ['reminder', reminder],
  ['review request', review],
  ['broadcast', () => broadcast()]
])('%s email', (_name, build) => {
  it('never emits guest- or owner-supplied markup raw', () => {
    const { html } = build();
    // What matters is that the payload cannot open a tag or close an
    // attribute. The substring `onerror=` survives escaping — neither
    // character is HTML-special — but sitting in a text node it is inert.
    expect(html).not.toContain(HOSTILE);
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

describe('offer-bearing emails', () => {
  it('show the code and the expiry as seen in the restaurant', () => {
    for (const build of [welcome, reminder]) {
      const { html, text } = build();
      expect(html).toContain('T-ABC234');
      expect(text).toContain('T-ABC234');
      // 03:59:59Z on the 29th is still the 28th in New York.
      expect(html).toContain('July 28, 2026');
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
      firstName: 'Alice',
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
    expect(html).not.toContain('View your offer');
  });

  it('includes the offer block when one is attached', () => {
    const { html, text } = broadcast({
      description: 'A free starter',
      code: 'T-XYZ789',
      url: 'https://test.local/offer/tok',
      expiresAt: EXPIRES,
      timeZone: NY
    });
    expect(html).toContain('T-XYZ789');
    expect(html).toContain('A free starter');
    expect(text).toContain('T-XYZ789');
  });

  it('uses the owner’s own subject rather than inventing one', () => {
    expect(broadcast().subject).toBe('A word from us');
  });
});

describe('review request email', () => {
  it('links to the restaurant’s review page', () => {
    const { html, text } = review();
    expect(html).toContain('https://g.page/r/test/review');
    expect(text).toContain('https://g.page/r/test/review');
  });
});
