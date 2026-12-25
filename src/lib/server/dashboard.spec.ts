import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { DAY_MS, HOUR_MS } from '#lib/wall-clock.js';
import {
  makeCampaign,
  makeCustomer,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { dashboardStats, recentActivity } from './dashboard.ts';
import { db } from './db/index.ts';
import { offer, partner, restaurant, reviewCountEntry } from './db/schema.ts';
import { todayInZone } from './time.ts';

const ago = (ms: number) => new Date(Date.now() - ms);
const T = ago(DAY_MS);

/** A welcome offer in each state, plus a clicked birthday offer that no tile counts. */
async function funnel(mode: 'online' | 'in-store' | 'both') {
  const r = await makeRestaurant({ redemption: mode });
  const welcome = await makeCampaign(r);
  const birthday = await makeCampaign(r, { type: 'birthday' });
  const stamps = [
    {},
    { clickedAt: T },
    { clickedAt: T, calledAt: T },
    { redeemedAt: T },
    { clickedAt: T, redeemedAt: T },
  ];
  for (const s of stamps) await makeOffer(await makeCustomer(r), welcome, s);
  await makeOffer(await makeCustomer(r), birthday, { clickedAt: T });
  return r;
}

describe('dashboardStats', () => {
  test.for([
    ['online', 3],
    ['in-store', 2],
    ['both', 4],
  ] as const)(
    'a %s restaurant counts welcome offers used through its own doors (%i of 5)',
    async ([mode, used], { db: _db }) => {
      const stats = await dashboardStats(await funnel(mode));
      // A call writes the click too, so it is one of the clicks, and named as a call.
      expect(stats).toMatchObject({ signups: 6, issued: 5, clicked: 3, called: 1, redeemed: 2 });
      expect(stats.used).toBe(used);
      expect(stats.rate).toBe(used / 5);
    },
  );

  test('a mode change keeps the old door’s stamps but stops counting them', async ({ db: _db }) => {
    const r = await funnel('online');
    await db().update(restaurant).set({ redemption: 'in-store' }).where(eq(restaurant.id, r.id));
    const stats = await dashboardStats({ ...r, redemption: 'in-store' });
    expect(stats.clicked).toBe(3);
    expect(stats.used).toBe(2);
  });

  test('groups the history by the restaurant’s own day', async ({ db: _db }) => {
    const r = await makeRestaurant({ timezone: 'America/New_York' });
    const welcome = await makeCampaign(r);
    // 02:00 UTC three days ago is the evening before in New York.
    const utcMidnight = Math.floor(Date.now() / DAY_MS) * DAY_MS - 3 * DAY_MS;
    const late = new Date(utcMidnight + 2 * HOUR_MS);
    const guest = await makeCustomer(r, { createdAt: late });
    await makeOffer(guest, welcome, { clickedAt: late });

    const stats = await dashboardStats(r);
    const localDay = todayInZone(late, r.timezone).date;
    expect(localDay).not.toBe(late.toISOString().slice(0, 10));
    expect(stats.history.signups).toEqual([{ day: localDay, value: 1 }]);
    expect(stats.history.clicks).toEqual([{ day: localDay, value: 1 }]);
    expect(stats.today).toBe(todayInZone(new Date(), r.timezone).date);
  });

  test('reads the review baseline, the latest total and the level before the history', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    const reading = (count: number, at: Date) =>
      db()
        .insert(reviewCountEntry)
        .values({ restaurantId: r.id, count, rating: 4.5, createdAt: at });
    const tenDaysAgo = Math.floor(Date.now() / DAY_MS) * DAY_MS - 10 * DAY_MS;
    await reading(80, ago(400 * DAY_MS));
    await reading(90, new Date(tenDaysAgo + 12 * HOUR_MS));
    await reading(91, new Date(tenDaysAgo + 13 * HOUR_MS));
    await reading(95, ago(DAY_MS));

    const stats = await dashboardStats(r);
    expect(stats.reviews).toMatchObject({ start: 80, current: 95, rating: 4.5 });
    expect(stats.history.reviewBaseline).toBe(80);
    // The last reading of a day stands for it.
    expect(stats.history.reviews.map((p) => p.value)).toEqual([91, 95]);
  });

  test('sources: none without a partner or referral, then each with its signups and uses', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    const welcome = await makeCampaign(r);
    const direct = await makeCustomer(r);
    await makeOffer(direct, welcome, { clickedAt: T });
    expect((await dashboardStats(r)).sources).toEqual([]);

    const [window] = await db()
      .insert(partner)
      .values({ restaurantId: r.id, name: 'The Bookshop', key: 'bookshop' })
      .returning();
    const fromPartner = await makeCustomer(r, { partnerId: window.id });
    await makeOffer(fromPartner, welcome, {});
    await makeCustomer(r, { referredByCustomerId: direct.id });

    const sources = await dashboardStats(r).then((s) => s.sources);
    const sum = (points: { value: number }[]) => points.reduce((n, p) => n + p.value, 0);
    expect(sources.map((s) => [s.kind, s.name, sum(s.signups), sum(s.used)])).toEqual([
      ['direct', 'Your own code', 1, 1],
      ['referral', 'Friends’ links', 1, 0],
      ['partner', 'The Bookshop', 1, 0],
    ]);
  });
});

test('recent activity lists the newest six real events, newest first', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const welcome = await makeCampaign(r);
  const [bookshop] = await db()
    .insert(partner)
    .values({ restaurantId: r.id, name: 'The Bookshop', key: 'bookshop' })
    .returning();
  const ana = await makeCustomer(r, { name: 'Ana', createdAt: ago(9 * HOUR_MS) });
  const ben = await makeCustomer(r, {
    name: 'Ben',
    createdAt: ago(8 * HOUR_MS),
    partnerId: bookshop.id,
  });
  await makeCustomer(r, { name: 'Cy', createdAt: ago(7 * HOUR_MS), referredByCustomerId: ana.id });
  const anaOffer = await makeOffer(ana, welcome, { clickedAt: ago(5 * HOUR_MS) });
  const [gift] = await makeOfferItems(anaOffer, [{ description: 'A free tiramisù' }]);
  await db().update(offer).set({ chosenItemId: gift.id }).where(eq(offer.id, anaOffer.id));
  // The first tap was a call.
  await makeOffer(ben, welcome, { clickedAt: ago(4 * HOUR_MS), calledAt: ago(4 * HOUR_MS) });
  const reading = (count: number, hours: number) =>
    db()
      .insert(reviewCountEntry)
      .values({ restaurantId: r.id, count, createdAt: ago(hours * HOUR_MS) });
  await reading(10, 3);
  await reading(10, 2); // no movement, no news
  await reading(12, 1);

  const items = await recentActivity(r.id);
  expect(items.map((i) => [i.title, i.detail, i.age])).toEqual([
    ['2 new Google reviews', 'Count 12, up from 10', '1 hour ago'],
    ['Called to order', 'Ben', '4 hours ago'],
    ['Offer link tapped', 'A free tiramisù · Ana', '5 hours ago'],
    ['New VIP signup', 'Cy, referred by Ana', '7 hours ago'],
    ['New VIP signup', 'Ben, from The Bookshop', '8 hours ago'],
    ['New VIP signup', 'Ana, from the table card', '9 hours ago'],
  ]);
});
