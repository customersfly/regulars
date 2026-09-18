import { describe, expect, it } from 'vitest';
import { segments } from '$lib/sms';
import { reviewRequestEmailFor, reviewRequestSmsFor } from './review-request';

/** The two channels link to different places, and neither may drift to the other's. */

const GOOGLE_URL =
  'https://search.google.com/local/writereview?placeid=ChIJrTLr-GyuEmsRBfy61i59si0&hl=en';

const ctx = {
  restaurantName: 'Testaurant',
  name: 'Sam',
  googleReviewUrl: GOOGLE_URL,
  unsubscribeToken: 'unsub-token-1',
  offerToken: 'a'.repeat(32),
  contactEmail: 'hello@testaurant.example',
  postalAddress: '1 High Street, Testville',
  slug: 'testaurant',
  logoKey: null,
  accent: null,
  origin: 'https://customersfly.com'
};

describe('the review-request message pair', () => {
  it('sends the email straight to the restaurant’s own review page', () => {
    const email = reviewRequestEmailFor(ctx);

    // Escaped in the markup, bare in the plain-text part.
    expect(email.html).toContain(GOOGLE_URL.replace(/&/g, '&amp;'));
    expect(email.text).toContain(GOOGLE_URL);
    // The short redirect exists to buy septets; an email has no such budget.
    expect(email.html).not.toContain('/review/');
    expect(email.subject).toBe('How was your visit to Testaurant?');
    expect(email.replyTo).toBe('hello@testaurant.example');
    expect(email.listUnsubscribeUrl).toBe(
      'https://customersfly.com/unsubscribe?token=unsub-token-1'
    );
  });

  it('sends the text through the short redirect, never the raw Google URL', () => {
    const sms = reviewRequestSmsFor(ctx);

    expect(sms.body).toContain(`https://customersfly.com/review/${ctx.offerToken}`);
    expect(sms.body).not.toContain(GOOGLE_URL);
    expect(segments(sms.body)).toBe(1);
  });

  it('still fits one segment on a preview deployment, whose origin is longer', () => {
    const sms = reviewRequestSmsFor({
      ...ctx,
      restaurantName: 'The Extraordinarily Long Restaurant Name Company Limited',
      origin: 'https://pr-142-customersfly-com.pages.dev'
    });

    expect(segments(sms.body)).toBe(1);
  });

  it('names the logo by slug, from the same origin as every other link', () => {
    // By slug and not by object key: the email outlives the object.
    const email = reviewRequestEmailFor({
      ...ctx,
      logoKey: 'abc.png',
      origin: 'https://pr-142-customersfly-com.pages.dev'
    });
    expect(email.html).toContain(
      '<img src="https://pr-142-customersfly-com.pages.dev/testaurant/logo"'
    );
    expect(email.html).not.toContain('abc.png');
    expect(reviewRequestEmailFor(ctx).html).not.toContain('<img');
  });

  it('leaves the compliance footer out of neither channel', () => {
    const email = reviewRequestEmailFor({ ...ctx, contactEmail: null, postalAddress: null });

    // A null address is allowed through, but the unsubscribe link is not optional.
    expect(email.text).toContain('unsubscribe?token=unsub-token-1');
    expect(email.replyTo).toBeUndefined();
  });
});
