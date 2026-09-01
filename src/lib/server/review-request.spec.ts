import { describe, expect, it } from 'vitest';
import { segments } from '$lib/sms';
import { reviewRequestEmailFor, reviewRequestSmsFor } from './review-request';

/**
 * The one rule this module exists to hold: the two channels link to *different*
 * places, and neither may drift to the other's.
 *
 * Three callers render this stage — the hourly backstop, the inline send at
 * redemption, and the admin retry worklist — so the failure being guarded here
 * is a fourth one copying the wrong half of the pair.
 */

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
  origin: 'https://customersfly.com'
};

describe('the review-request message pair', () => {
  it('sends the email straight to the restaurant’s own review page', () => {
    const email = reviewRequestEmailFor(ctx);

    // Escaped in the markup, bare in the plain-text part. A real review URL
    // carries query parameters, so the `&` is the interesting character here.
    expect(email.html).toContain(GOOGLE_URL.replace(/&/g, '&amp;'));
    expect(email.text).toContain(GOOGLE_URL);
    // Nothing in the mail should route through the short redirect: it exists to
    // buy septets, and an email has no such budget to spend.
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
    // By slug and not by object key: the email outlives the object, which a
    // later replace deletes. And a preview deployment holds its own R2
    // objects, so a URL pointing at production would 404 from there.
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

    // A null address is allowed through — the shell decides what to render — but
    // the unsubscribe link is not optional on any marketing mail.
    expect(email.text).toContain('unsubscribe?token=unsub-token-1');
    expect(email.replyTo).toBeUndefined();
  });
});
