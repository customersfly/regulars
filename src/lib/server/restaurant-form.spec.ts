import { describe, expect, it } from 'vitest';
import { formOf } from '../../tests/support/requests';
import { parseRestaurantForm, parseRestaurantSettings } from './restaurant-form';

/**
 * The two admin restaurant parsers. On the create form the ordering site is the
 * load-bearing field: every guest's /go/{token} link redirects to it, so a
 * restaurant cannot be created without one, and only an absolute http(s)
 * address is a place a redirect can send someone. On the settings form the
 * point is what it will not read.
 */

const VALID = {
  name: 'Testaurant',
  slug: 'testaurant',
  offerDescription: 'A free starter on your next visit',
  redemption: 'online',
  orderingUrl: 'https://order.testaurant.test',
  timezone: 'America/New_York'
};

function parse(over: Record<string, string> = {}) {
  return parseRestaurantForm(formOf({ ...VALID, ...over }));
}

describe('parseRestaurantForm', () => {
  it('accepts a complete form, on plain http too, which a small restaurant site may still be', () => {
    const result = parse();
    expect(result.message).toBeNull();
    expect(result.parsed.orderingUrl).toBe('https://order.testaurant.test');
    expect(result.parsed.welcomePromoCode).toBeNull();
    expect(parse({ orderingUrl: 'http://order.testaurant.test/menu' }).message).toBeNull();
  });

  it('requires the ordering site or a phone for orders whenever the link has an online door', () => {
    for (const redemption of ['online', 'both']) {
      expect(parse({ redemption, orderingUrl: '' }).message).toBe(
        "Please enter the link to the restaurant's online ordering site, or a phone for orders."
      );
      // A phone stands in: the call door is then the only one.
      const byPhone = parse({ redemption, orderingUrl: '', orderingPhone: '(617) 555-0142' });
      expect(byPhone.message).toBeNull();
      expect(byPhone.parsed).toMatchObject({ orderingUrl: null, orderingPhone: '+16175550142' });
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

  it('stores the phone for orders as E.164, and none when it is left empty', () => {
    expect(parse().parsed.orderingPhone).toBeNull();
    expect(parse({ orderingPhone: '(617) 555-0142' }).parsed.orderingPhone).toBe('+16175550142');
  });

  it('refuses a phone for orders that will not dial, whatever the mode', () => {
    const message =
      'Please enter a valid phone number. Include the country code if you’re outside the US.';
    expect(parse({ orderingPhone: '555-0142' }).message).toBe(message);
    expect(
      parse({ redemption: 'in-store', orderingUrl: '', orderingPhone: '555-0142' }).message
    ).toBe(message);
  });

  it('insists on a redemption mode it knows', () => {
    expect(parse({ redemption: '' }).message).toBe('Please choose how guests redeem their offer.');
    expect(parse({ redemption: 'counter' }).message).toBe(
      'Please choose how guests redeem their offer.'
    );
    expect(parse({ redemption: 'both' }).parsed.redemption).toBe('both');
  });

  it.each([
    'order.testaurant.test', // no scheme: new URL() rejects it
    'ftp://order.testaurant.test', // parses, but /go cannot redirect there
    'javascript:alert(1)' // parses, and must never become a redirect target
  ])('rejects an ordering site that is not absolute http(s): %s', (orderingUrl) => {
    expect(parse({ orderingUrl }).message).toBe(
      'The ordering site link must be a full http(s) address.'
    );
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

  it('still requires name, slug, offer text and a real timezone', () => {
    expect(parse({ name: '' }).message).toContain('restaurant name');
    expect(parse({ slug: '' }).message).not.toBeNull();
    expect(parse({ offerDescription: '' }).message).toContain('welcome offer');
    expect(parse({ timezone: 'Mars/Olympus_Mons' }).message).toContain('timezone');
  });

  it.each(['g.page/r/test/review', 'javascript:alert(1)'])(
    'rejects a review link /review cannot redirect to: %s',
    (googleReviewUrl) => {
      expect(parse({ googleReviewUrl }).message).toBe(
        'The Google review link must be a full http(s) address.'
      );
    }
  );

  it('names the reply-to address when it is not a real one', () => {
    expect(parse({ contactEmail: 'not an address' }).message).toBe(
      'Please enter a valid reply-to address.'
    );
  });
});

describe('parseRestaurantSettings', () => {
  const SETTINGS = {
    name: 'Testaurant',
    redemption: 'both',
    timezone: 'America/New_York',
    address: '12 Leonard St',
    googleReviewUrl: 'https://g.page/r/test/review',
    googlePlaceId: 'place-1'
  };

  it('reads the provisioning facts', () => {
    const result = parseRestaurantSettings(formOf(SETTINGS));
    expect(result.message).toBeNull();
    expect(result.parsed).toEqual(SETTINGS);
  });

  it('reads nothing the owner edits, whatever is posted', () => {
    // A crafted post carrying the owner's fields reaches nothing: `parsed` is
    // exactly the columns the settings save writes.
    const result = parseRestaurantSettings(
      formOf({
        ...SETTINGS,
        slug: 'smuggled',
        orderingUrl: 'https://evil.test',
        orderingPhone: '+16175550199',
        contactEmail: 'x@evil.test',
        offerDescription: 'Hijacked',
        welcomePromoCode: 'HIJACK'
      })
    );
    expect(Object.keys(result.parsed).sort()).toEqual(
      ['address', 'googlePlaceId', 'googleReviewUrl', 'name', 'redemption', 'timezone'].sort()
    );
  });

  it('treats empty optional fields as none', () => {
    const result = parseRestaurantSettings(
      formOf({ ...SETTINGS, address: '', googleReviewUrl: '', googlePlaceId: '' })
    );
    expect(result.parsed).toMatchObject({
      address: null,
      googleReviewUrl: null,
      googlePlaceId: null
    });
  });

  it('shares the create form’s messages for name, mode and timezone', () => {
    expect(parseRestaurantSettings(formOf({ ...SETTINGS, name: '' })).message).toBe(
      'Please enter the restaurant name.'
    );
    expect(parseRestaurantSettings(formOf({ ...SETTINGS, redemption: 'counter' })).message).toBe(
      'Please choose how guests redeem their offer.'
    );
    expect(parseRestaurantSettings(formOf({ ...SETTINGS, timezone: 'Nowhere' })).message).toBe(
      'Please choose a valid timezone.'
    );
    expect(
      parseRestaurantSettings(formOf({ ...SETTINGS, googleReviewUrl: 'g.page/r/test' })).message
    ).toBe('The Google review link must be a full http(s) address.');
  });
});
