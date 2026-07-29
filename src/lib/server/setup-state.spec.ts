import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { customer } from './db/schema';
import { SETUP_CHECKS, restaurantActivity, setupGaps } from './setup-state';

/** Everything present, so each test can knock out exactly one thing. */
const COMPLETE = {
  isDemo: false,
  address: '134 Hampshire St, Cambridge, MA 02139',
  googleReviewUrl: 'https://g.page/r/test/review',
  contactEmail: 'hello@oleana.test',
  hasOwner: true,
  hasStaffCredential: true
};

describe('setupGaps', () => {
  it('reports a fully provisioned restaurant as ready', () => {
    expect(setupGaps(COMPLETE)).toEqual({ kind: 'ready' });
  });

  it.each([
    ['address', { address: null }],
    ['review-link', { googleReviewUrl: null }],
    ['contact-email', { contactEmail: null }],
    ['owner', { hasOwner: false }],
    ['staff-login', { hasStaffCredential: false }]
  ])('flags %s on its own', (key, missing) => {
    const state = setupGaps({ ...COMPLETE, ...missing });

    expect(state.kind).toBe('gaps');
    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual([key]);
  });

  it('treats an empty string like a missing value', () => {
    // The form stores '' as null, but nothing stops a direct write — and the
    // email footer already falls back on blank via `||` rather than `??`, so
    // the dashboard has to agree with it about what counts as absent.
    const state = setupGaps({ ...COMPLETE, address: '', contactEmail: '' });

    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual([
      'address',
      'contact-email'
    ]);
  });

  it('lists every gap in the declared order, not the order they were checked', () => {
    const state = setupGaps({
      isDemo: false,
      address: null,
      googleReviewUrl: null,
      contactEmail: null,
      hasOwner: false,
      hasStaffCredential: false
    });

    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual(
      SETUP_CHECKS.map((c) => c.key)
    );
  });

  it('says "demo" rather than "ready" for the demo restaurant', () => {
    // The one that matters. The demo genuinely has no owner and no staff
    // login — its redemption page is login-free on purpose — so an empty gap
    // list would render as Ready and assert something untrue. Two of the five
    // checks really are inapplicable; the other three it simply passes.
    expect(setupGaps({ ...COMPLETE, isDemo: true, hasOwner: false, hasStaffCredential: false }))
      .toEqual({ kind: 'demo' });
  });

  it('gives every check a label and a consequence', () => {
    // The copy is the feature — a gap nobody can act on is just a red dot.
    for (const check of SETUP_CHECKS) {
      expect(check.label.length).toBeGreaterThan(0);
      expect(check.consequence.length).toBeGreaterThan(0);
    }
  });
});

describe('restaurantActivity', () => {
  beforeEach(resetDb);

  it('leaves a restaurant with no guests out of the map entirely', async () => {
    await makeRestaurant();

    // Absent rather than zeroed, which is what makes the caller's
    // `?? EMPTY_ACTIVITY` load-bearing rather than decorative.
    expect((await restaurantActivity()).size).toBe(0);
  });

  it('counts signups and redemptions, and dates the newest signup', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const first = await makeCustomer(rest.id);
    const second = await makeCustomer(rest.id);

    await makeOffer(
      { restaurantId: rest.id, customerId: first.id, campaignId: campaign.id },
      { redeemedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: second.id, campaignId: campaign.id });

    const activity = (await restaurantActivity()).get(rest.id);

    expect(activity).toMatchObject({ vips: 2, redemptions: 1 });
    // Seconds since the newest signup, straight from SQL — just made, so ~0.
    expect(activity?.lastSignupAgeSeconds).toBeLessThan(60);
  });

  it('keeps each restaurant’s numbers to itself', async () => {
    const busy = await makeRestaurant();
    const quiet = await makeRestaurant();
    const { campaign } = await makeWelcome(busy.id);
    const guest = await makeCustomer(busy.id);
    await makeOffer(
      { restaurantId: busy.id, customerId: guest.id, campaignId: campaign.id },
      { redeemedAt: new Date() }
    );
    await makeCustomer(quiet.id);

    const activity = await restaurantActivity();

    expect(activity.get(busy.id)).toMatchObject({ vips: 1, redemptions: 1 });
    expect(activity.get(quiet.id)).toMatchObject({ vips: 1, redemptions: 0 });
  });

  it('does not count an offer that was never redeemed', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id });

    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ vips: 1, redemptions: 0 });
  });

  it('drops a restaurant entirely once its guests are deleted', async () => {
    // Why walking the signup rows alone is complete: `offer.customerId` is NOT
    // NULL and cascades, so deleting a guest takes their offers with them —
    // even the demo purge, which deletes guests wholesale. There is no such
    // thing as a restaurant holding redemptions but no guests, which is what
    // makes a reconciling second pass over the offer totals unreachable.
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { redeemedAt: new Date() }
    );
    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ redemptions: 1 });

    const db = await testDb();
    await db.delete(customer);

    expect((await restaurantActivity()).has(rest.id)).toBe(false);
  });
});
