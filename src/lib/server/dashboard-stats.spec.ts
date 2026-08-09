import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { reviewCountEntry } from './db/schema';
import { localToday } from './dashboard-history';
import { ownerStats } from './dashboard-stats';

/**
 * The figures the dashboard leads with, and the shape the components read.
 *
 * The assembly under test pulls five results out of one `Promise.all`; the risk
 * it carries is a silent mismatch between that array and its destructuring, which
 * no type would catch and which would land on the page an owner opens first.
 */

beforeEach(resetDb);

describe('a restaurant with nothing yet', () => {
  it('reports zeroes, a null rate, and no reviews — never NaN', async () => {
    const rest = await makeRestaurant();
    const stats = await ownerStats(rest);

    expect(stats.signups).toBe(0);
    expect(stats.redeemed).toBe(0);
    expect(stats.issued).toBe(0);
    // 0/0 is NaN, and "NaN%" is what an owner would read on their first day.
    expect(stats.redemptionRate).toBeNull();
    expect(stats.estimatedCents).toBe(0);
    expect(stats.reviews).toBeNull();
    expect(stats.history.signups).toEqual([]);
  });

  it('dates itself in the restaurant’s timezone, and says which one', async () => {
    const rest = await makeRestaurant({ timezone: 'Asia/Tokyo' });
    const stats = await ownerStats(rest);
    expect(stats.today).toBe(localToday('Asia/Tokyo'));
    // Carried so "as of" and "counting since" — instants, not calendar days —
    // render in the restaurant's zone rather than drifting to the reader's.
    expect(stats.timezone).toBe('Asia/Tokyo');
  });

  it('reports zero redemptions, which is what the revenue chart’s empty state reads', async () => {
    // The revenue series always *has* buckets — a quiet month is thirty real
    // zeroes — so the card decides between "nothing yet" and "nothing lately"
    // from this figure rather than from the array being empty.
    const rest = await makeRestaurant();
    expect((await ownerStats(rest)).redeemed).toBe(0);
  });
});

describe('the headline figures', () => {
  it('counts signups, and this week separately', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: new Date(Date.now() - 30 * 86_400_000) });

    const stats = await ownerStats(rest);
    expect(stats.signups).toBe(2);
    expect(stats.signupsThisWeek).toBe(1);
  });

  it('divides redemptions by everything issued, expired offers included', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    // Issued, ignored, and long expired. It stays in the denominator: removing it
    // would make the rate *rise* the more guests ignored their offer.
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { expiresAt: new Date(Date.now() - 86_400_000) }
    );

    const stats = await ownerStats(rest);
    expect(stats.issued).toBe(2);
    expect(stats.redeemed).toBe(1);
    expect(stats.redemptionRate).toBe(0.5);
  });

  it('estimates revenue as recorded plus unrecorded at the average check', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({ avgCheckCents: 5000 });
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 7300 }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: null }
    );

    const stats = await ownerStats(rest);
    expect(stats.recordedCents).toBe(7300);
    expect(stats.estimatedCents).toBe(7300 + 5000);
    expect(stats.avgCheck).toEqual({ cents: 5000, source: 'configured', sampleSize: 0 });
  });

  it('estimates from the restaurant’s own checks when no average is configured', async () => {
    // The gap this closes: with `avg_check_cents` at 0 — its default, and where
    // it stays for any restaurant nobody set one for — the tile reported the
    // recorded half and read like the whole story.
    const { rest, welcome, cust } = await makeWelcomedGuest({ avgCheckCents: 0 });
    for (const cents of [3000, 4000, 5000]) {
      const other = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
        { redeemedAt: new Date(), checkAmountCents: cents }
      );
    }
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: null }
    );

    const stats = await ownerStats(rest);
    expect(stats.avgCheck).toEqual({ cents: 4000, source: 'recorded', sampleSize: 3 });
    expect(stats.recordedCents).toBe(12_000);
    expect(stats.estimatedCents).toBe(12_000 + 4000);
  });

  it('estimates nothing, and says so, when there is no average to be had', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({ avgCheckCents: 0 });
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: null }
    );

    const stats = await ownerStats(rest);
    // Reported as `none` rather than as a zero average, because the tile has
    // different things to say about "estimated at $0" and "not estimated".
    expect(stats.avgCheck).toMatchObject({ cents: 0, source: 'none' });
    expect(stats.estimatedCents).toBe(0);
  });

  it('values the chart at the derived average too, so the bars sum to the tile', async () => {
    // The tile is the sum of these bars. A chart still estimating at the unset
    // 0 while the tile estimated at the derived average would leave two numbers
    // on one page that cannot both be right.
    const { rest, welcome, cust } = await makeWelcomedGuest({ avgCheckCents: 0 });
    for (const cents of [2000, 2000, 2000]) {
      const other = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
        { redeemedAt: new Date(), checkAmountCents: cents }
      );
    }
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: null }
    );

    const stats = await ownerStats(rest);
    const charted = stats.history.estimatedCents.reduce((sum, p) => sum + p.value, 0);
    expect(charted).toBe(stats.estimatedCents);
    expect(charted).toBe(6000 + 2000);
  });

  it('scopes the offer figures to the welcome campaign', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: broadcast.id },
      { redeemedAt: new Date(), checkAmountCents: 9999 }
    );

    const stats = await ownerStats(rest);
    expect(stats.issued).toBe(1);
    expect(stats.recordedCents).toBe(0);
  });

  it('excludes another restaurant entirely', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id);

    expect((await ownerStats(mine)).signups).toBe(0);
  });
});

describe('the review summary', () => {
  async function addReading(restaurantId: string, count: number, createdAt: Date, rating = 4.5) {
    const db = await testDb();
    await db
      .insert(reviewCountEntry)
      .values({ restaurantId, count, rating, source: 'places', createdAt });
  }

  it('takes the oldest reading as the baseline and the newest as now', async () => {
    const rest = await makeRestaurant();
    const first = new Date(Date.now() - 40 * 86_400_000);
    await addReading(rest.id, 87, first);
    await addReading(rest.id, 114, new Date(), 4.6);

    const stats = await ownerStats(rest);
    expect(stats.reviews).toMatchObject({ start: 87, current: 114, rating: 4.6 });
    expect(stats.reviews!.since).toBe(first.toISOString());
  });

  it('makes a lone reading its own baseline rather than leaving start unset', async () => {
    const rest = await makeRestaurant();
    await addReading(rest.id, 40, new Date());

    const stats = await ownerStats(rest);
    expect(stats.reviews).toMatchObject({ start: 40, current: 40 });
  });

  it('serialises the timestamps, since the component receives them over the wire', async () => {
    const rest = await makeRestaurant();
    await addReading(rest.id, 40, new Date());

    const stats = await ownerStats(rest);
    // Dates survive SvelteKit's serialisation, but `new Date(...)` in the
    // component has to accept whatever arrives — strings are what it is written
    // against, so this pins the contract rather than trusting it.
    expect(typeof stats.reviews!.updatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(stats.reviews!.updatedAt))).toBe(false);
  });

  it('reports whether a Google listing is connected at all', async () => {
    const without = await makeRestaurant({ googlePlaceId: null });
    const withPlace = await makeRestaurant({ googlePlaceId: 'ChIJtest' });

    expect((await ownerStats(without)).hasPlaceId).toBe(false);
    expect((await ownerStats(withPlace)).hasPlaceId).toBe(true);
  });
});

describe('the history handed to the charts', () => {
  it('carries a point for the day a redemption happened', async () => {
    const rest = await makeRestaurant({ timezone: 'America/New_York', avgCheckCents: 4000 });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const redeemedAt = new Date();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt, checkAmountCents: 2500 }
    );

    const stats = await ownerStats(rest);
    const day = localToday(rest.timezone, redeemedAt);
    expect(stats.history.redemptions).toEqual([{ day, value: 1 }]);
    expect(stats.history.estimatedCents).toEqual([{ day, value: 2500 }]);
  });

  it('sums to the lifetime totals when all the history is inside the window', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const cents of [1000, 2000, 3000]) {
      const cust = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { redeemedAt: new Date(), checkAmountCents: cents }
      );
    }

    const stats = await ownerStats(rest);
    const charted = stats.history.recordedCents.reduce((sum, p) => sum + p.value, 0);
    // The tile and the chart are the same money seen two ways; if this drifts,
    // one of them is lying.
    expect(charted).toBe(stats.recordedCents);
  });
});
