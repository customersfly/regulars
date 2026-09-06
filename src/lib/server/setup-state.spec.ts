import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { customer } from './db/schema';
import { SETUP_CHECKS, restaurantActivity, setupGaps } from './setup-state';

/** Everything present, so each test can knock out exactly one thing. */
const COMPLETE = {
  isDemo: false,
  redemption: 'online',
  orderingUrl: 'https://order.oleana.test',
  address: '134 Hampshire St, Cambridge, MA 02139',
  googleReviewUrl: 'https://g.page/r/test/review',
  contactEmail: 'hello@oleana.test',
  hasOwner: true
};

describe('setupGaps', () => {
  it('reports a fully provisioned restaurant as ready', () => {
    expect(setupGaps(COMPLETE)).toEqual({ kind: 'ready' });
  });

  it.each([
    ['ordering-url', { orderingUrl: null }],
    ['address', { address: null }],
    ['review-link', { googleReviewUrl: null }],
    ['contact-email', { contactEmail: null }],
    ['owner', { hasOwner: false }]
  ])('flags %s on its own', (key, missing) => {
    const state = setupGaps({ ...COMPLETE, ...missing });

    expect(state.kind).toBe('gaps');
    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual([key]);
  });

  it('does not want an ordering site from an in-store-only restaurant', () => {
    // No door lands there, so its absence costs nothing — and "ready" must be
    // reachable for a counter restaurant that will never have one.
    expect(setupGaps({ ...COMPLETE, redemption: 'in-store', orderingUrl: null })).toEqual({
      kind: 'ready'
    });
    // Both doors still need it: the online one has nowhere to go.
    const both = setupGaps({ ...COMPLETE, redemption: 'both', orderingUrl: null });
    expect(both.kind === 'gaps' && both.gaps.map((g) => g.key)).toEqual(['ordering-url']);
    // A mode the code does not know reads as online — the strict verdict.
    const odd = setupGaps({ ...COMPLETE, redemption: 'counter', orderingUrl: null });
    expect(odd.kind).toBe('gaps');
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
      redemption: 'online',
      orderingUrl: null,
      address: null,
      googleReviewUrl: null,
      contactEmail: null,
      hasOwner: false
    });

    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual(
      SETUP_CHECKS.map((c) => c.key)
    );
  });

  it('says "demo" rather than "ready" for the demo restaurant', () => {
    // The one that matters. The demo genuinely has no owner — on purpose — so
    // an empty gap list would render as Ready and assert something untrue. One
    // check really is inapplicable; the others it simply passes.
    expect(setupGaps({ ...COMPLETE, isDemo: true, hasOwner: false })).toEqual({ kind: 'demo' });
  });

  it('gives every check a label, a settled name and a consequence', () => {
    // The copy is the feature — a gap nobody can act on is just a red dot. The
    // settled name is the checklist's half: it lists every check, ticked or
    // not, so each one needs a wording that reads under a tick as well.
    for (const check of SETUP_CHECKS) {
      expect(check.label.length).toBeGreaterThan(0);
      expect(check.have.length).toBeGreaterThan(0);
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

  it('counts signups and link clicks, and dates the newest signup', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const first = await makeCustomer(rest.id);
    const second = await makeCustomer(rest.id);

    await makeOffer(
      { restaurantId: rest.id, customerId: first.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: second.id, campaignId: campaign.id });

    const activity = (await restaurantActivity()).get(rest.id);

    expect(activity).toMatchObject({ vips: 2, clicks: 1 });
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
      { clickedAt: new Date() }
    );
    await makeCustomer(quiet.id);

    const activity = await restaurantActivity();

    expect(activity.get(busy.id)).toMatchObject({ vips: 1, clicks: 1 });
    expect(activity.get(quiet.id)).toMatchObject({ vips: 1, clicks: 0 });
  });

  it('does not count an offer whose link was never used', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id });

    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ vips: 1, clicks: 0 });
  });

  it('gives a seven-day signup series, zero-filled, with today last', async () => {
    // Fixed-offset so "three days ago" is exactly 72 hours ago; in a DST zone
    // the same subtraction lands an hour either side of the boundary twice a
    // year, which is a flake and not a finding.
    const rest = await makeRestaurant({ timezone: 'UTC' });
    const now = new Date();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: daysFromNow(-3, now) });
    await makeCustomer(rest.id, { createdAt: daysFromNow(-3, now) });

    const activity = (await restaurantActivity(now)).get(rest.id);

    // Index 6 is today, index 0 is six days back. The empty days are the point:
    // a series that only carried the days something happened on would draw the
    // same line for a busy week and a quiet one.
    expect(activity?.signupDays).toEqual([0, 0, 0, 2, 0, 0, 1]);
  });

  it('keeps a restaurant whose last signup predates the window, with a flat week', async () => {
    const rest = await makeRestaurant({ timezone: 'UTC' });
    const now = new Date();
    await makeCustomer(rest.id, { createdAt: daysFromNow(-20, now) });

    const activity = (await restaurantActivity(now)).get(rest.id);

    // Present, counted, and flat — "no signups this week" is a fact about the
    // week. Only a restaurant with no guests at all leaves the map.
    expect(activity).toMatchObject({ vips: 1, signupDays: [0, 0, 0, 0, 0, 0, 0] });
  });

  it('buckets a signup by the restaurant’s own local day, not by UTC', async () => {
    // 02:00 UTC is the previous evening in New York — the case `localDay`
    // exists for, and the one a UTC `date_trunc` gets wrong for every
    // restaurant west of Greenwich on its busiest shift of the week.
    const now = new Date('2026-08-30T12:00:00Z');
    const dinner = new Date('2026-08-30T02:00:00Z');

    const utc = await makeRestaurant({ timezone: 'UTC' });
    const newYork = await makeRestaurant({ timezone: 'America/New_York' });
    await makeCustomer(utc.id, { createdAt: dinner });
    await makeCustomer(newYork.id, { createdAt: dinner });

    const activity = await restaurantActivity(now);

    // Same instant, same seven-day window, different slot: 30 August in UTC,
    // the 29th in New York. Both series still end on their own "today".
    expect(activity.get(utc.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(activity.get(newYork.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 1, 0]);
  });

  it('drops a restaurant entirely once its guests are deleted', async () => {
    // Why walking the signup rows alone is complete: `offer.customerId` is NOT
    // NULL and cascades, so deleting a guest takes their offers with them —
    // even the demo purge, which deletes guests wholesale. There is no such
    // thing as a restaurant holding clicks but no guests, which is what makes
    // a reconciling second pass over the offer totals unreachable.
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ clicks: 1 });

    const db = await testDb();
    await db.delete(customer);

    expect((await restaurantActivity()).has(rest.id)).toBe(false);
  });
});
