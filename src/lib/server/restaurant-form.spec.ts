import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { restaurantForm, restaurantSettings } from './restaurant-form';

/**
 * The two admin restaurant schemas. On the create form the ordering site is
 * the load-bearing field: every guest's /go/{token} link redirects to it, and
 * only an absolute http(s) address is a place a redirect can send someone
 * (whether the mode needs one at all is the create handler's check). On the
 * settings form the point is what it will not read.
 */

const VALID = {
  name: 'Testaurant',
  slug: 'testaurant',
  offerDescription: 'A free starter on your next visit',
  welcomePromoCode: '',
  redemption: 'online',
  orderingUrl: 'https://order.testaurant.test',
  timezone: 'America/New_York',
  contactEmail: '',
  googleReviewUrl: '',
  googlePlaceId: '',
  address: ''
};

/** The first message on each field, by field name. */
function problems(result: v.SafeParseResult<v.GenericSchema>) {
  if (result.success) return {};
  const nested = v.flatten(result.issues).nested ?? {};
  return Object.fromEntries(Object.entries(nested).map(([key, messages]) => [key, messages?.[0]]));
}

const parse = (over: Record<string, unknown> = {}) =>
  v.safeParse(restaurantForm, { ...VALID, ...over });

const problemsOf = (over: Record<string, unknown> = {}) => problems(parse(over));

describe('restaurantForm', () => {
  it('accepts a complete form, on plain http too, which a small restaurant site may still be', () => {
    const result = parse();
    expect(result.success && result.output).toMatchObject({
      orderingUrl: 'https://order.testaurant.test',
      welcomePromoCode: null,
      contactEmail: null
    });
    expect(parse({ orderingUrl: 'http://order.testaurant.test/menu' }).success).toBe(true);
  });

  it('lets any mode leave the ordering site empty, for the handler to require by mode', () => {
    const result = parse({ redemption: 'in-store', orderingUrl: '' });
    expect(result.success && result.output).toMatchObject({
      redemption: 'in-store',
      orderingUrl: null
    });
  });

  it('still refuses a broken ordering site on an in-store-only restaurant', () => {
    // A present address is checked in every mode, so switching the mode later
    // can never expose a link /go cannot redirect to.
    expect(problemsOf({ redemption: 'in-store', orderingUrl: 'order.testaurant.test' })).toEqual({
      orderingUrl: 'The ordering site link must be a full http(s) address.'
    });
  });

  it('insists on a redemption mode it knows', () => {
    expect(problemsOf({ redemption: '' })).toEqual({
      redemption: 'Please choose how guests redeem their offer.'
    });
    expect(problemsOf({ redemption: 'counter' })).toEqual({
      redemption: 'Please choose how guests redeem their offer.'
    });
  });

  it.each([
    'order.testaurant.test', // no scheme: new URL() rejects it
    'ftp://order.testaurant.test', // parses, but /go cannot redirect there
    'javascript:alert(1)' // parses, and must never become a redirect target
  ])('rejects an ordering site that is not absolute http(s): %s', (orderingUrl) => {
    expect(problemsOf({ orderingUrl })).toEqual({
      orderingUrl: 'The ordering site link must be a full http(s) address.'
    });
  });

  it('normalizes the slug and the welcome promo code, and treats an empty code as none', () => {
    const result = parse({ slug: ' Testaurant ', welcomePromoCode: '  welcome10 ' });
    expect(result.success && result.output).toMatchObject({
      slug: 'testaurant',
      welcomePromoCode: 'WELCOME10'
    });
  });

  it('refuses an unusable promo code with the shared message', () => {
    expect(problemsOf({ welcomePromoCode: 'has spaces' }).welcomePromoCode).toContain(
      'Promo codes are'
    );
  });

  it('names a reserved signup URL beside its field', () => {
    expect(problemsOf({ slug: 'admin' })).toEqual({
      slug: 'That URL name is reserved by the app.'
    });
  });

  it('still requires name, slug, offer text and a real timezone, each on its own field', () => {
    expect(
      problemsOf({ name: ' ', slug: '', offerDescription: '', timezone: 'Mars/Olympus_Mons' })
    ).toEqual({
      name: 'Please enter the restaurant name.',
      slug: expect.any(String),
      offerDescription: 'Please describe the welcome offer.',
      timezone: 'Please choose a valid timezone.'
    });
  });

  it.each(['g.page/r/test/review', 'javascript:alert(1)'])(
    'rejects a review link /review cannot redirect to: %s',
    (googleReviewUrl) => {
      expect(problemsOf({ googleReviewUrl })).toEqual({
        googleReviewUrl: 'The Google review link must be a full http(s) address.'
      });
    }
  );

  it('lower-cases the reply-to address, and names it when it is not a real one', () => {
    const result = parse({ contactEmail: 'Hello@Testaurant.TEST' });
    expect(result.success && result.output.contactEmail).toBe('hello@testaurant.test');
    expect(problemsOf({ contactEmail: 'not an address' })).toEqual({
      contactEmail: 'Please enter a valid reply-to address.'
    });
  });
});

describe('restaurantSettings', () => {
  const SETTINGS = {
    name: 'Testaurant',
    redemption: 'both',
    timezone: 'America/New_York',
    address: '12 Leonard St',
    googleReviewUrl: 'https://g.page/r/test/review',
    googlePlaceId: 'place-1'
  };

  const settings = (over: Record<string, unknown> = {}) =>
    v.safeParse(restaurantSettings, { ...SETTINGS, ...over });

  it('reads the provisioning facts', () => {
    const result = settings();
    expect(result.success && result.output).toEqual(SETTINGS);
  });

  it('reads nothing the owner edits, whatever is posted', () => {
    // A crafted post carrying the owner's fields reaches nothing: the output is
    // exactly the columns the settings save writes.
    const result = settings({
      slug: 'smuggled',
      orderingUrl: 'https://evil.test',
      contactEmail: 'x@evil.test',
      offerDescription: 'Hijacked',
      welcomePromoCode: 'HIJACK'
    });
    expect(Object.keys(result.success ? result.output : {}).sort()).toEqual(
      ['address', 'googlePlaceId', 'googleReviewUrl', 'name', 'redemption', 'timezone'].sort()
    );
  });

  it('treats empty optional fields as none', () => {
    const result = settings({ address: '', googleReviewUrl: '', googlePlaceId: '' });
    expect(result.success && result.output).toMatchObject({
      address: null,
      googleReviewUrl: null,
      googlePlaceId: null
    });
  });

  it('shares the create form’s messages for name, mode, timezone and review link', () => {
    expect(problems(settings({ name: '' }))).toEqual({ name: 'Please enter the restaurant name.' });
    expect(problems(settings({ redemption: 'counter' }))).toEqual({
      redemption: 'Please choose how guests redeem their offer.'
    });
    expect(problems(settings({ timezone: 'Nowhere' }))).toEqual({
      timezone: 'Please choose a valid timezone.'
    });
    expect(problems(settings({ googleReviewUrl: 'g.page/r/test' }))).toEqual({
      googleReviewUrl: 'The Google review link must be a full http(s) address.'
    });
  });
});
