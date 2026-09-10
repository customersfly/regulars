import { beforeEach, describe, expect, it } from 'vitest';
import { testDb, resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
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
const eastern = () => makeRestaurant({ timezone: 'America/New_York' });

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
      timezone: rest.timezone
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
      timezone: rest.timezone
    });
    expect(history.signups).toEqual([{ day: localToday(rest.timezone, at), value: 2 }]);
  });

  it('excludes another restaurant’s guests', async () => {
    const mine = await eastern();
    const theirs = await eastern();
    await makeCustomer(theirs.id, {});

    const history = await dashboardHistory({
      restaurantId: mine.id,
      timezone: mine.timezone
    });
    expect(history.signups).toEqual([]);
  });

  it('drops history older than the window rather than piling it on the edge', async () => {
    const rest = await eastern();
    await makeCustomer(rest.id, { createdAt: new Date(Date.now() - 400 * 86_400_000) });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone
    });
    expect(history.signups).toEqual([]);
  });
});

describe('in-store redemptions', () => {
  it('counts a day’s redemptions as one point, scoped like the clicks', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({ timezone: 'America/New_York' });
    const second = await makeCustomer(rest.id);
    const redeemedAt = new Date();

    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt }
    );
    // A clicked-but-not-redeemed offer is a click, not a redemption.
    await makeOffer(
      { restaurantId: rest.id, customerId: second.id, campaignId: welcome.id },
      { clickedAt: redeemedAt }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      campaignIds: [welcome.id]
    });

    expect(history.redemptions).toEqual([{ day: localToday(rest.timezone, redeemedAt), value: 1 }]);
    expect(history.clicks).toEqual([{ day: localToday(rest.timezone, redeemedAt), value: 1 }]);
  });

  it('is an empty series, not a missing one, for a restaurant with none', async () => {
    const { rest } = await makeWelcomedGuest();
    const history = await dashboardHistory({ restaurantId: rest.id, timezone: rest.timezone });
    expect(history.redemptions).toEqual([]);
  });
});

describe('link clicks', () => {
  it('counts a day’s clicks as one point', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest({ timezone: 'America/New_York' });
    const second = await makeCustomer(rest.id);
    const clickedAt = new Date();

    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: second.id, campaignId: welcome.id },
      { clickedAt }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      campaignIds: [welcome.id]
    });

    expect(history.clicks).toEqual([{ day: localToday(rest.timezone, clickedAt), value: 2 }]);
  });

  it('ignores an offer whose link was never used — a click is a guest, not a send', async () => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      campaignIds: [welcome.id]
    });
    expect(history.clicks).toEqual([]);
  });

  it('buckets a late-night click into the shift it belongs to', async () => {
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
      { clickedAt: lateShift }
    );

    const history = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      campaignIds: [welcome.id]
    });
    expect(history.clicks[0].day).toBe(localToday('America/New_York', lateShift));
    expect(history.clicks[0].day).not.toBe(lateShift.toISOString().slice(0, 10));
  });

  it('scopes to the signup campaigns, so the chart matches the total above it', async () => {
    // The welcome campaign and every partner sign count; a broadcast's clicks
    // do not, exactly as the headline figures above the chart have it.
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const viaSign = await makeCustomer(rest.id);
    const other = await makeCustomer(rest.id);
    const sign = await makePartner(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    const clickedAt = new Date();

    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: viaSign.id, campaignId: sign.campaign.id },
      { clickedAt }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: broadcast.id },
      { clickedAt }
    );

    const scoped = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone,
      campaignIds: [welcome.id, sign.campaign.id]
    });
    expect(scoped.clicks).toEqual([{ day: localToday(rest.timezone, clickedAt), value: 2 }]);

    // With no campaigns to scope to, every campaign's clicks count — the same
    // fallback the dashboard's headline figures use.
    const all = await dashboardHistory({
      restaurantId: rest.id,
      timezone: rest.timezone
    });
    expect(all.clicks[0].value).toBe(3);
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
      timezone: rest.timezone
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
      timezone: rest.timezone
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
      timezone: rest.timezone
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
      timezone: rest.timezone
    });
    expect(history.reviewBaseline).toBeNull();
  });

  it('excludes another restaurant’s readings', async () => {
    const mine = await eastern();
    const theirs = await eastern();
    await addReading(theirs.id, 500, new Date());

    const history = await dashboardHistory({
      restaurantId: mine.id,
      timezone: mine.timezone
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
      timezone: rest.timezone
    });
    expect(history).toEqual({
      signups: [],
      clicks: [],
      redemptions: [],
      reviews: [],
      reviewBaseline: null
    });
  });
});
