import { beforeEach, describe, expect, it } from 'vitest';
import { testDb, resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { reviewCountEntry } from './db/schema';
import { dashboardHistory, localToday } from './dashboard-history';

/**
 * These assertions are mostly about one thing: a day on this dashboard is a day
 * in the restaurant's own timezone. Grouped by UTC instead, a Friday dinner
 * service in New York lands half on Saturday, and the owner's busiest shift
 * disappears into two half-columns.
 */

beforeEach(resetDb);

/** A restaurant in Eastern time, where UTC is 4–5 hours ahead of local. */
const eastern = () => makeRestaurant({ timezone: 'America/New_York', avgCheckCents: 5000 });

async function addReading(
  restaurantId: string,
  count: number,
  createdAt: Date,
  rating: number | null = 4.5
) {
  const db = await testDb();
  await db
    .insert(reviewCountEntry)
    .values({ restaurantId, count, rating, source: 'places', createdAt });
}

describe('localToday', () => {
  it('reads the date in the restaurant’s zone, not the server’s', () => {
    // 02:00 UTC on the 29th is still the 28th in New York — which is the day the
    // restaurant was open, and the day its owner counts.
    const instant = new Date('2026-07-29T02:00:00Z');
    expect(localToday('America/New_York', instant)).toBe('2026-07-28');
    expect(localToday('UTC', instant)).toBe('2026-07-29');
    expect(localToday('Asia/Tokyo', instant)).toBe('2026-07-29');
  });
});

describe('signups', () => {
  it('buckets a signup into the restaurant’s local day', async () => {
    const rest = await eastern();
    const now = new Date();
    // 02:00 UTC today, which is late yesterday evening in New York.
    const lateEvening = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2, 0, 0)
    );
    await makeCustomer(rest.id, { createdAt: lateEvening });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    expect(history.signups).toEqual([
      { day: localToday('America/New_York', lateEvening), value: 1 }
    ]);
    // And that is a different day from the UTC one, or this test proves nothing.
    expect(history.signups[0].day).not.toBe(lateEvening.toISOString().slice(0, 10));
  });

  it('counts several signups on one day as one point', async () => {
    const rest = await eastern();
    const at = new Date();
    await makeCustomer(rest.id, { createdAt: at });
    await makeCustomer(rest.id, { createdAt: at });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    expect(history.signups).toEqual([{ day: localToday(rest.timezone, at), value: 2 }]);
  });

  it('excludes another restaurant’s guests', async () => {
    const mine = await eastern();
    const theirs = await eastern();
    await makeCustomer(theirs.id, {});

    const history = await dashboardHistory({
      restaurantId: mine.id,
      timezone: mine.timezone,
      avgCheckCents: 0
    });
    expect(history.signups).toEqual([]);
  });

  it('drops history older than the window rather than piling it on the edge', async () => {
    const rest = await eastern();
    await makeCustomer(rest.id, { createdAt: new Date(Date.now() - 400 * 86_400_000) });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    expect(history.signups).toEqual([]);
  });
});

describe('redemptions and revenue', () => {
  it('estimates a day at recorded checks plus the average for those without', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({
      timezone: 'America/New_York',
      avgCheckCents: 5000
    });
    const second = await makeCustomer(rest.id);
    const redeemedAt = new Date();

    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt, checkAmountCents: 7300 }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: second.id, campaignId: welcome.id },
      { redeemedAt, checkAmountCents: null }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents,
      campaignId: welcome.id
    });

    const day = localToday(rest.timezone, redeemedAt);
    expect(history.redemptions).toEqual([{ day, value: 2 }]);
    // Recorded is only what staff typed in; estimated adds the modelled half.
    expect(history.recordedCents).toEqual([{ day, value: 7300 }]);
    expect(history.estimatedCents).toEqual([{ day, value: 7300 + 5000 }]);
  });

  it('leaves estimated equal to recorded when no average check is set', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({ avgCheckCents: 0 });
    const redeemedAt = new Date();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt, checkAmountCents: null }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0,
      campaignId: welcome.id
    });
    expect(history.estimatedCents).toEqual(history.recordedCents);
  });

  it('ignores an issued-but-unredeemed offer — revenue starts at the counter', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents,
      campaignId: welcome.id
    });
    expect(history.redemptions).toEqual([]);
    expect(history.estimatedCents).toEqual([]);
  });

  it('buckets a late-night redemption into the shift it belongs to', async () => {
    const rest = await eastern();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const now = new Date();
    // 03:00 UTC is 11pm the previous day in New York — the Friday dinner rush.
    const lateShift = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 0, 0)
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: lateShift, checkAmountCents: 4000 }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents,
      campaignId: welcome.id
    });
    expect(history.redemptions[0].day).toBe(localToday('America/New_York', lateShift));
    expect(history.redemptions[0].day).not.toBe(lateShift.toISOString().slice(0, 10));
  });

  it('scopes to the welcome campaign, so the chart matches the total above it', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    const redeemedAt = new Date();

    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt, checkAmountCents: 1000 }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: broadcast.id },
      { redeemedAt, checkAmountCents: 9999 }
    );

    const scoped = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0,
      campaignId: welcome.id
    });
    expect(scoped.recordedCents).toEqual([{ day: localToday(rest.timezone, redeemedAt), value: 1000 }]);

    // Without a welcome campaign to scope to, every campaign's redemptions count
    // — the same fallback the dashboard's headline figures use.
    const all = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    expect(all.recordedCents[0].value).toBe(10_999);
  });
});

describe('review readings', () => {
  it('returns one point per day, at the last reading of that day', async () => {
    const rest = await eastern();
    const now = new Date();
    const morning = new Date(now.getTime() - 6 * 3_600_000);
    await addReading(rest.id, 110, morning);
    await addReading(rest.id, 114, now);

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    const today = localToday(rest.timezone, now);
    // Both readings fall on the same local day, so only the newer survives.
    expect(history.reviews.filter((p) => p.day === today)).toEqual([{ day: today, value: 114 }]);
  });

  it('follows a count downwards — a deleted review really does lower it', async () => {
    // The reason this is not `max(count)` per day. A max would hold the total at
    // its high-water mark and quietly refuse to report the loss.
    const rest = await eastern();
    const now = new Date();
    await addReading(rest.id, 114, new Date(now.getTime() - 3_600_000));
    await addReading(rest.id, 113, now);

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    expect(history.reviews.at(-1)!.value).toBe(113);
  });

  it('returns the last reading before the window as the opening level', async () => {
    const rest = await eastern();
    await addReading(rest.id, 40, new Date(Date.now() - 400 * 86_400_000));
    await addReading(rest.id, 87, new Date(Date.now() - 300 * 86_400_000));
    await addReading(rest.id, 114, new Date());

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    // The newest of the out-of-window readings, not the oldest: it is the level
    // the chart's left edge starts from.
    expect(history.reviewBaseline).toBe(87);
    expect(history.reviews).toEqual([{ day: localToday(rest.timezone), value: 114 }]);
  });

  it('has no baseline when every reading is inside the window', async () => {
    const rest = await eastern();
    await addReading(rest.id, 114, new Date());

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: 0
    });
    expect(history.reviewBaseline).toBeNull();
  });

  it('excludes another restaurant’s readings', async () => {
    const mine = await eastern();
    const theirs = await eastern();
    await addReading(theirs.id, 500, new Date());

    const history = await dashboardHistory({
      restaurantId: mine.id,
      timezone: mine.timezone,
      avgCheckCents: 0
    });
    expect(history.reviews).toEqual([]);
    expect(history.reviewBaseline).toBeNull();
  });
});

describe('a restaurant with no history at all', () => {
  it('returns empty series rather than throwing or inventing zeroes', async () => {
    const rest = await eastern();
    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });
    expect(history).toEqual({
      signups: [],
      redemptions: [],
      recordedCents: [],
      estimatedCents: [],
      reviews: [],
      reviewBaseline: null
    });
  });
});
