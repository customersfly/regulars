import { describe, expect, it } from 'vitest';
import { parseRestaurantForm } from './restaurant-form';

/**
 * The shared create/edit parser. The ordering site is the load-bearing field:
 * every guest's /go/{token} link redirects to it, so a restaurant cannot be
 * saved without one, and only an absolute http(s) address is a place a
 * redirect can send someone.
 */

const VALID = {
  name: 'Testaurant',
  slug: 'testaurant',
  offerDescription: 'A free starter on your next visit',
  redemption: 'online',
  orderingUrl: 'https://order.testaurant.test',
  timezone: 'America/New_York'
};

function formWith(fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

function parse(over: Record<string, string> = {}, includeSlug = true) {
  return parseRestaurantForm(formWith({ ...VALID, ...over }), { includeSlug });
}

describe('parseRestaurantForm', () => {
  it('accepts a complete form', () => {
    const result = parse();
    expect(result.message).toBeNull();
    expect(result.parsed.orderingUrl).toBe('https://order.testaurant.test');
    expect(result.parsed.welcomePromoCode).toBeNull();
  });

  it('requires the ordering site whenever the link has an online door', () => {
    for (const redemption of ['online', 'both']) {
      expect(parse({ redemption, orderingUrl: '' }).message).toBe(
        "Please enter the link to the restaurant's online ordering site."
      );
    }
  });

  it('lets an in-store-only restaurant leave the ordering site empty', () => {
    const result = parse({ redemption: 'in-store', orderingUrl: '' });
    expect(result.message).toBeNull();
    expect(result.parsed.redemption).toBe('in-store');
    expect(result.parsed.orderingUrl).toBeNull();
  });

  it('still refuses a broken ordering site on an in-store-only restaurant', () => {
    // A present address is checked in every mode, so switching the mode later
    // can never expose a link /go cannot redirect to.
    expect(parse({ redemption: 'in-store', orderingUrl: 'order.testaurant.test' }).message).toBe(
      'The ordering site link must be a full http(s) address.'
    );
  });

  it('insists on a redemption mode it knows', () => {
    expect(parse({ redemption: '' }).message).toBe('Please choose how guests redeem their offer.');
    expect(parse({ redemption: 'counter' }).message).toBe(
      'Please choose how guests redeem their offer.'
    );
    expect(parse({ redemption: 'both' }).parsed.redemption).toBe('both');
  });

  it.each([
    'order.testaurant.test', // no scheme — new URL() rejects it
    'ftp://order.testaurant.test', // parses, but /go cannot redirect there
    'javascript:alert(1)', // parses, and must never become a redirect target
    'not a url'
  ])('rejects an ordering site that is not absolute http(s): %s', (orderingUrl) => {
    expect(parse({ orderingUrl }).message).toBe(
      'The ordering site link must be a full http(s) address.'
    );
  });

  it('accepts plain http, which a small restaurant site may still be', () => {
    expect(parse({ orderingUrl: 'http://order.testaurant.test/menu' }).message).toBeNull();
  });

  it('normalizes the welcome promo code and treats empty as none', () => {
    expect(parse({ welcomePromoCode: '  welcome10 ' }).parsed.welcomePromoCode).toBe('WELCOME10');
    expect(parse({ welcomePromoCode: '' }).parsed.welcomePromoCode).toBeNull();
  });

  it('refuses an unusable promo code with the shared message', () => {
    const result = parse({ welcomePromoCode: 'has spaces' });
    expect(result.message).toContain('Promo codes are');
    expect(result.parsed.welcomePromoCode).toBeNull();
  });

  it('still requires name, offer text and a real timezone', () => {
    expect(parse({ name: '' }).message).toContain('restaurant name');
    expect(parse({ offerDescription: '' }).message).toContain('welcome offer');
    expect(parse({ timezone: 'Mars/Olympus_Mons' }).message).toContain('timezone');
  });

  it('takes the stored slug on the edit form instead of reading the field', () => {
    const form = formWith({ ...VALID, slug: 'smuggled-slug' });
    const result = parseRestaurantForm(form, { includeSlug: false, existingSlug: 'testaurant' });
    expect(result.message).toBeNull();
    expect(result.parsed.slug).toBe('testaurant');
  });
});
