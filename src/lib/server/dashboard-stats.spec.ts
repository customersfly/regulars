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
import { dashboardStats } from './dashboard-stats';
import { DEMO_BASELINE } from './demo-stats';

// The assembly pulls six results out of one `Promise.all`; the risk is a
// silent mismatch between that array and its destructuring.

beforeEach(resetDb);

describe('a restaurant with nothing yet', () => {
  it('reports zeroes, a null rate, and no reviews — never NaN', async () => {
    const rest = await makeRestaurant();
    const stats = await dashboardStats(rest);

    expect(stats.signups).toBe(0);
    expect(stats.clicked).toBe(0);
    expect(stats.issued).toBe(0);
    // 0/0 is NaN, and "NaN%" is what an owner would read on their first day.
    expect(stats.rate).toBeNull();
    expect(stats.reviews).toBeNull();
    expect(stats.history.signups).toEqual([]);
  });

  it('dates itself in the restaurant’s timezone, and says which one', async () => {
    const rest = await makeRestaurant({ timezone: 'Asia/Tokyo' });
    const stats = await dashboardStats(rest);
    expect(stats.today).toBe(localToday('Asia/Tokyo'));
    // Carried so "as of" and "counting since" render in the restaurant's zone.
    expect(stats.timezone).toBe('Asia/Tokyo');
  });

  it('reports zero clicks, which is what the clicks chart’s empty state reads', async () => {
    // The series always has buckets, so the card reads this figure, not the array's length.
    const rest = await makeRestaurant();
    expect((await dashboardStats(rest)).clicked).toBe(0);
  });
});

describe('the headline figures', () => {
  it('counts signups, and this week separately', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: new Date(Date.now() - 30 * 86_400_000) });

    const stats = await dashboardStats(rest);
    expect(stats.signups).toBe(2);
    expect(stats.signupsThisWeek).toBe(1);
  });

  it('divides clicks by everything issued, ignored offers included', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    // Issued and never opened stays in the denominator.
    await makeOffer({ restaurantId: rest.id, customerId: other.id, campaignId: welcome.id });

    const stats = await dashboardStats(rest);
    expect(stats.issued).toBe(2);
    expect(stats.clicked).toBe(1);
    expect(stats.rate).toBe(0.5);
  });

  it('scopes the offer figures to the welcome campaign', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: broadcast.id },
      { clickedAt: new Date() }
    );

    const stats = await dashboardStats(rest);
    expect(stats.issued).toBe(1);
    expect(stats.clicked).toBe(0);
  });

  it('lays the generated baseline over a demo restaurant’s own counts', async () => {
    const demo = await makeRestaurant({ isDemo: true });
    await makeCustomer(demo.id);

    expect((await dashboardStats(demo)).signups).toBe(DEMO_BASELINE.totalSignups + 1);
  });

  it('excludes another restaurant entirely', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id);

    expect((await dashboardStats(mine)).signups).toBe(0);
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

    const stats = await dashboardStats(rest);
    expect(stats.reviews).toMatchObject({ start: 87, current: 114, rating: 4.6 });
    expect(stats.reviews!.since).toBe(first.toISOString());
  });

  it('makes a lone reading its own baseline rather than leaving start unset', async () => {
    const rest = await makeRestaurant();
    await addReading(rest.id, 40, new Date());

    const stats = await dashboardStats(rest);
    expect(stats.reviews).toMatchObject({ start: 40, current: 40 });
  });

  it('serialises the timestamps, since the component receives them over the wire', async () => {
    const rest = await makeRestaurant();
    await addReading(rest.id, 40, new Date());

    const stats = await dashboardStats(rest);
    // The component is written against strings; this pins the contract.
    expect(typeof stats.reviews!.updatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(stats.reviews!.updatedAt))).toBe(false);
  });

  it('reports whether a Google listing is connected at all', async () => {
    const without = await makeRestaurant({ googlePlaceId: null });
    const withPlace = await makeRestaurant({ googlePlaceId: 'ChIJtest' });

    expect((await dashboardStats(without)).hasPlaceId).toBe(false);
    expect((await dashboardStats(withPlace)).hasPlaceId).toBe(true);
  });
});

describe('the in-store figures', () => {
  it('counts a redemption once, in redeemed and in used, and never as a click', async () => {
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    const c = await makeCustomer(rest.id);
    const d = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: b.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    // Both doors: one offer, used once.
    await makeOffer(
      { restaurantId: rest.id, customerId: c.id, campaignId: welcome.id },
      { clickedAt: new Date(), redeemedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: d.id, campaignId: welcome.id });

    const stats = await dashboardStats(rest);

    expect(stats.redemption).toBe('both');
    expect(stats.issued).toBe(4);
    expect(stats.clicked).toBe(2);
    expect(stats.redeemed).toBe(2);
    expect(stats.used).toBe(3);
    expect(stats.rate).toBe(0.75);
  });

  it('counts an in-store restaurant’s uses by its redemptions alone', async () => {
    // A counter restaurant that was `both` keeps its old online clicks, and
    // they are not uses of a door it no longer has.
    const rest = await makeRestaurant({ redemption: 'in-store' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (const stamps of [{ clickedAt: new Date() }, { redeemedAt: new Date() }]) {
      const cust = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        stamps
      );
    }

    const stats = await dashboardStats(rest);
    expect(stats).toMatchObject({ issued: 2, clicked: 1, redeemed: 1, used: 1, rate: 0.5 });
  });

  it('carries the mode, and reads an unknown one as online', async () => {
    expect((await dashboardStats(await makeRestaurant())).redemption).toBe('online');
    expect(
      (await dashboardStats(await makeRestaurant({ redemption: 'in-store' }))).redemption
    ).toBe('in-store');
    const rest = await makeRestaurant();
    expect((await dashboardStats({ ...rest, redemption: 'counter' })).redemption).toBe('online');
  });

  it('charts a redemption on its day, and the chart sums to the tile', async () => {
    const rest = await makeRestaurant({ redemption: 'in-store', timezone: 'America/New_York' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const redeemedAt = new Date();
    for (let i = 0; i < 2; i++) {
      const cust = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { redeemedAt }
      );
    }

    const stats = await dashboardStats(rest);
    expect(stats.history.redemptions).toEqual([
      { day: localToday(rest.timezone, redeemedAt), value: 2 }
    ]);
    expect(stats.history.clicks).toEqual([]);
    const charted = stats.history.redemptions.reduce((sum, p) => sum + p.value, 0);
    expect(charted).toBe(stats.redeemed);
  });
});

describe('the history handed to the charts', () => {
  it('carries a point for the day a link was clicked', async () => {
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const clickedAt = new Date();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt }
    );

    const stats = await dashboardStats(rest);
    const day = localToday(rest.timezone, clickedAt);
    expect(stats.history.clicks).toEqual([{ day, value: 1 }]);
  });

  it('sums to the lifetime total when all the history is inside the window', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    for (let i = 0; i < 3; i++) {
      const cust = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { clickedAt: new Date() }
      );
    }

    const stats = await dashboardStats(rest);
    const charted = stats.history.clicks.reduce((sum, p) => sum + p.value, 0);
    // The tile and the chart are the same clicks seen two ways.
    expect(charted).toBe(stats.clicked);
    expect(charted).toBe(3);
  });
});
