import { describe, expect, it } from 'vitest';
import { ago, DAY, HOUR, MINUTE } from '../../tests/support/clock';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeReviewReading,
  makeWelcome,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { customer } from './db/schema';
import { DIRECT_SOURCE } from '#lib/constants.js';
import { ACTIVITY_LIMIT } from '#lib/dashboard/activity.js';
import {
  addDays,
  flowDelta,
  HISTORY_DAYS,
  rangeFor,
  type DayPoint
} from '#lib/dashboard/series.js';
import {
  DEMO_BASELINE,
  dashboardStats,
  demoActivity,
  demoHistory,
  localToday,
  recentActivity,
  restaurantActivity
} from './dashboard';

// Mostly one thing: a day on this dashboard is a day in the restaurant's own
// timezone. Which stamps count as used is use-rule.spec's table, not this file's.

const total = (points: readonly DayPoint[]) => points.reduce((sum, p) => sum + p.value, 0);
/** A restaurant in Eastern time, where UTC is 4 to 5 hours ahead of local. */
const eastern = () => makeRestaurant({ timezone: 'America/New_York' });
/** 02:00 UTC today: late yesterday evening in New York. */
const lateEvening = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2));
};

describe('localToday', () => {
  it('reads the date in the restaurant’s zone, not the server’s', () => {
    const instant = new Date('2026-07-29T02:00:00Z');
    expect(localToday('America/New_York', instant)).toBe('2026-07-28');
    expect(localToday('UTC', instant)).toBe('2026-07-29');
    expect(localToday('Asia/Tokyo', instant)).toBe('2026-07-29');
  });
});

describe('dashboardStats: the headline figures', () => {
  test('reports zeroes, a null rate and no reviews for a new restaurant, dated in its zone', async ({
    db: _db
  }) => {
    const stats = await dashboardStats(await makeRestaurant({ timezone: 'Asia/Tokyo' }));

    expect(stats).toMatchObject({
      signups: 0,
      clicked: 0,
      called: 0,
      issued: 0,
      rate: null,
      reviews: null,
      hasPlaceId: false
    });
    expect(stats.history).toEqual({
      signups: [],
      clicks: [],
      redemptions: [],
      reviews: [],
      reviewBaseline: null
    });
    expect(stats.sources).toEqual([]);
    expect(stats).toMatchObject({ today: localToday('Asia/Tokyo'), timezone: 'Asia/Tokyo' });
  });

  test('counts every signup, however old, and never another restaurant’s', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: ago(400 * DAY) });
    await makeCustomer((await makeRestaurant()).id);

    expect((await dashboardStats(rest)).signups).toBe(2);
  });

  test('rates the welcome campaign’s offers alone, ignored ones included', async ({ db: _db }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: other.id, campaignId: welcome.id });
    // A broadcast's click is not a welcome figure, on the tile or its chart.
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: broadcast.id },
      { clickedAt: new Date() }
    );

    const stats = await dashboardStats(rest);
    expect(stats).toMatchObject({ issued: 2, clicked: 1, rate: 0.5 });
    expect(total(stats.history.clicks)).toBe(1);
  });

  test('counts a call inside the clicks, so the tile can say how many were calls', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const at = new Date();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: at, calledAt: at }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { clickedAt: at }
    );

    expect(await dashboardStats(rest)).toMatchObject({ issued: 2, clicked: 2, called: 1, used: 2 });
  });

  test('counts an in-store restaurant’s uses by its redemptions alone, and says its listing is connected', async ({
    db: _db
  }) => {
    // The rule is use-rule.spec's; this pins that the tiles pass the
    // restaurant's own doors. Old online clicks are not uses of a door it no
    // longer has.
    const { rest, welcome, cust } = await makeWelcomedGuest({
      redemption: 'in-store',
      googlePlaceId: 'ChIJtest'
    });
    const other = await makeCustomer(rest.id);
    const scope = { restaurantId: rest.id, campaignId: welcome.id };
    await makeOffer({ ...scope, customerId: cust.id }, { clickedAt: new Date() });
    await makeOffer({ ...scope, customerId: other.id }, { redeemedAt: new Date() });

    expect(await dashboardStats(rest)).toMatchObject({
      issued: 2,
      clicked: 1,
      redeemed: 1,
      used: 1,
      rate: 0.5,
      hasPlaceId: true
    });
  });

  test('counts every campaign’s offers when there is no welcome campaign', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: broadcast.id },
      { clickedAt: new Date() }
    );

    const stats = await dashboardStats(rest);
    expect(stats.clicked).toBe(1);
    expect(total(stats.history.clicks)).toBe(1);
  });
});

describe('dashboardStats: the review summary', () => {
  test('takes the oldest reading as the baseline and the newest as now', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const first = ago(40 * DAY);
    await makeReviewReading(rest.id, 87, first);
    await makeReviewReading(rest.id, 114, new Date(), { rating: 4.6 });

    const { reviews } = await dashboardStats(rest);
    expect(reviews).toMatchObject({ start: 87, current: 114, rating: 4.6 });
    // Strings: the component receives them over the wire.
    expect(reviews!.since).toBe(first.toISOString());
    expect(Number.isNaN(Date.parse(reviews!.updatedAt))).toBe(false);
  });

  test('makes a lone reading its own baseline', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makeReviewReading(rest.id, 40, new Date());

    expect((await dashboardStats(rest)).reviews).toMatchObject({ start: 40, current: 40 });
  });
});

describe('dashboardStats: the history behind the charts', () => {
  test('buckets signups into the restaurant’s local day and drops those older than the window', async ({
    db: _db
  }) => {
    const rest = await eastern();
    const at = lateEvening();
    await makeCustomer(rest.id, { createdAt: at });
    await makeCustomer(rest.id, { createdAt: at });
    // Dropped, not piled on the window's edge.
    await makeCustomer(rest.id, { createdAt: ago(400 * DAY) });

    const { history } = await dashboardStats(rest);
    expect(history.signups).toEqual([{ day: localToday(rest.timezone, at), value: 2 }]);
    // A different day from the UTC one, or this test proves nothing.
    expect(history.signups[0].day).not.toBe(at.toISOString().slice(0, 10));
  });

  test('charts clicks and redemptions on their local day, summing to the tiles', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest({
      timezone: 'America/New_York',
      redemption: 'both'
    });
    const second = await makeCustomer(rest.id);
    const third = await makeCustomer(rest.id);
    const at = lateEvening();
    const scope = { restaurantId: rest.id, campaignId: welcome.id };
    await makeOffer({ ...scope, customerId: cust.id }, { clickedAt: at });
    await makeOffer({ ...scope, customerId: second.id }, { clickedAt: at, redeemedAt: at });
    // Issued and never opened: not a point on either chart.
    await makeOffer({ ...scope, customerId: third.id });

    const stats = await dashboardStats(rest);
    const day = localToday(rest.timezone, at);
    expect(stats.history.clicks).toEqual([{ day, value: 2 }]);
    expect(stats.history.redemptions).toEqual([{ day, value: 1 }]);
    expect(total(stats.history.clicks)).toBe(stats.clicked);
    expect(total(stats.history.redemptions)).toBe(stats.redeemed);
  });

  test('keeps the last review reading of each day, opening at the newest before the window', async ({
    db: _db
  }) => {
    // Not `max(count)`: a deleted review really does lower the total.
    const rest = await eastern();
    await makeReviewReading(rest.id, 40, ago(400 * DAY));
    await makeReviewReading(rest.id, 87, ago(300 * DAY));
    await makeReviewReading(rest.id, 114, ago(HOUR));
    await makeReviewReading(rest.id, 113, new Date());
    await makeReviewReading((await eastern()).id, 500, ago(300 * DAY));

    const { history } = await dashboardStats(rest);
    expect(history.reviewBaseline).toBe(87);
    expect(history.reviews).toEqual([{ day: localToday(rest.timezone), value: 113 }]);
  });
});

describe('dashboardStats: signups by source', () => {
  test('draws a row per source once there is a partner, adding up to the signups', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeCustomer(rest.id);
    await makeCustomer(rest.id);
    // No partner codes and no referrals: no table at all.
    expect((await dashboardStats(rest)).sources).toEqual([]);

    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    await makeCustomer(rest.id, { partnerId: barber.id });

    const stats = await dashboardStats(rest);
    expect(stats.sources.map((s) => s.name)).toEqual([DIRECT_SOURCE, 'Main Street Barber']);
    expect(stats.sources.map((s) => total(s.signups))).toEqual([2, 1]);
    expect(stats.sources.reduce((sum, s) => sum + total(s.signups), 0)).toBe(stats.signups);
  });
});

describe('dashboardStats: the demo', () => {
  const demo = () => makeRestaurant({ isDemo: true, redemption: 'both' });
  const on = (series: DayPoint[], day: string) => series.find((p) => p.day === day)!.value;

  test('lays the baseline over the counted figures and rates the sum', async ({ db: _db }) => {
    const empty = await dashboardStats(await demo());
    const rest = await demo();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    const stats = await dashboardStats(rest);
    expect(stats).toMatchObject({
      signups: empty.signups + 1,
      issued: empty.issued + 1,
      clicked: empty.clicked + 1,
      redeemed: empty.redeemed,
      used: empty.used + 1,
      hasPlaceId: false,
      sources: []
    });
    expect(stats.rate).toBe(stats.used / stats.issued);
    expect(stats.reviews).toMatchObject({
      start: DEMO_BASELINE.googleReviewsStart,
      current: DEMO_BASELINE.googleReviewsCurrent
    });
  });

  test('counts the baseline’s uses by the same door rule as the live ones', async ({ db: _db }) => {
    const online = await makeRestaurant({ isDemo: true, redemption: 'online' });
    const inStore = await makeRestaurant({ isDemo: true, redemption: 'in-store' });

    const both = await dashboardStats(await demo());

    expect((await dashboardStats(online)).used).toBe(both.clicked);
    expect((await dashboardStats(inStore)).used).toBe(both.redeemed);
    expect(both.used).toBeGreaterThan(Math.max(both.clicked, both.redeemed));
    expect(both.used).toBeLessThan(both.clicked + both.redeemed);
  });

  test('never shows a range with more than all time', async ({ db: _db }) => {
    // Guards #154: all time counts every generated day, so no range can outgrow it.
    const stats = await dashboardStats(await demo());
    expect(total(stats.history.signups)).toBeLessThan(stats.signups);
    expect(total(stats.history.clicks)).toBeLessThan(stats.clicked);
    expect(total(stats.history.redemptions)).toBeLessThan(stats.redeemed);
  });

  test('puts a visitor’s signup on the day it happened, not all on today', async ({ db: _db }) => {
    const empty = await dashboardStats(await demo());
    const rest = await demo();
    await makeCustomer(rest.id, { createdAt: ago(3 * DAY) });

    const stats = await dashboardStats(rest);
    const threeDaysAgo = addDays(stats.today, -3);
    expect(on(stats.history.signups, threeDaysAgo)).toBe(
      on(empty.history.signups, threeDaysAgo) + 1
    );
    expect(on(stats.history.signups, stats.today)).toBe(on(empty.history.signups, stats.today));
  });
});

describe('demoHistory', () => {
  const today = '2026-09-28';

  it('generates every day the longest range compares, stably and the right way up', () => {
    const history = demoHistory(today);

    for (const series of [history.signups, history.clicks, history.redemptions, history.reviews]) {
      expect(series).toHaveLength(HISTORY_DAYS + 1);
      expect(series[0].day).toBe(addDays(today, -HISTORY_DAYS));
      expect(series.at(-1)!.day).toBe(today);
    }
    // Derived from the dates, never Math.random(): stable across requests and viewers.
    expect(demoHistory(today)).toEqual(history);

    // No day has more uses than signups, and the counter is the quieter door.
    const signups = new Map(history.signups.map((p) => [p.day, p.value]));
    for (const point of [...history.clicks, ...history.redemptions]) {
      expect(point.value, point.day).toBeLessThanOrEqual(signups.get(point.day)!);
    }
    expect(total(history.redemptions)).toBeGreaterThan(0);
    expect(total(history.redemptions)).toBeLessThan(total(history.clicks));
    expect(history.reviews[0].value).toBe(DEMO_BASELINE.googleReviewsStart);
    expect(history.reviews.at(-1)!.value).toBe(DEMO_BASELINE.googleReviewsCurrent);
  });

  it('reads up over 30 and 90 days, and gives every range a percentage, on any day', () => {
    // Guards #155: each day's wobble cancels over a range, so a growing
    // restaurant's figures never read down, whichever day the visitor comes.
    // Every month end of 2026 (all seven weekdays among them), the DST changes
    // either side of the Atlantic, the turn of the year and a leap day.
    const days = [
      ...['01-31', '02-28', '03-31', '04-30', '05-31', '06-30'],
      ...['07-31', '08-31', '09-30', '10-31', '11-30', '12-31'],
      ...['03-08', '03-29', '10-25', '11-01']
    ].map((day) => `2026-${day}`);
    for (const day of [...days, '2027-01-01', '2028-02-29']) {
      const history = demoHistory(day);
      for (const series of [history.signups, history.clicks, history.redemptions]) {
        expect(flowDelta(series, day, rangeFor('7d')).ratio, day).not.toBeNull();
        for (const key of ['30d', '90d'] as const) {
          const { ratio } = flowDelta(series, day, rangeFor(key));
          expect(ratio, `${key} ${day}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe('recentActivity', () => {
  test('names where each signup came from, newest first', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    const friend = await makeCustomer(rest.id, { name: 'Ada', createdAt: ago(30 * MINUTE) });
    await makeCustomer(rest.id, {
      name: 'Ben',
      partnerId: barber.id,
      createdAt: ago(20 * MINUTE)
    });
    await makeCustomer(rest.id, {
      name: 'Cy',
      referredByCustomerId: friend.id,
      createdAt: ago(10 * MINUTE)
    });

    const items = await recentActivity(rest.id);

    // A friend's link, a partner's code or the table card: each names its way in.
    expect(items.map((i) => i.kind)).toEqual(['signup', 'signup', 'signup']);
    expect(items[0].detail).toMatch(/Cy.*Ada/);
    expect(items[1].detail).toMatch(/Ben.*Main Street Barber/);
    expect(items[2].detail).toContain('Ada');
    expect(new Set(items.map((i) => i.detail)).size).toBe(3);
    expect(items[0].age).toBe('10 minutes ago');
  });

  test('reports a call as one row of its own, never as a click as well', async ({ db: _db }) => {
    const rest = await makeRestaurant({ orderingPhone: '+16175550142' });
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { name: 'Eve', createdAt: ago(HOUR) });
    const at = ago(10 * MINUTE);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { description: 'A free starter', clickedAt: at, calledAt: at }
    );

    const items = await recentActivity(rest.id);

    expect(items.map((i) => [i.kind, i.title])).toEqual([
      ['call', 'Called to order'],
      ['signup', 'New VIP signup']
    ]);
    expect(items[0].detail).toContain('A free starter');
    expect(items[0].detail).toContain('Eve');
  });

  test('reports a call that came after an online click as its own row, at its own time', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant({ orderingPhone: '+16175550142' });
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { name: 'Fay', createdAt: ago(2 * HOUR) });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: ago(HOUR), calledAt: ago(10 * MINUTE) }
    );

    const items = await recentActivity(rest.id);

    expect(items.map((i) => i.kind)).toEqual(['call', 'click', 'signup']);
    expect(items[0].age).toBe('10 minutes ago');
  });

  test('reports a tap and an in-store redemption with the gift chosen', async ({ db: _db }) => {
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { name: 'Dee', createdAt: ago(90 * MINUTE) });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { description: 'A free tiramisù', clickedAt: ago(HOUR), redeemedAt: ago(5 * MINUTE) }
    );

    const items = await recentActivity(rest.id);

    expect(items.map((i) => i.kind)).toEqual(['redemption', 'click', 'signup']);
    for (const door of items.slice(0, 2)) {
      expect(door.detail).toContain('A free tiramisù');
      expect(door.detail).toContain('Dee');
    }
    expect(new Set(items.map((i) => i.title)).size).toBe(3);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  test('reports only the review readings that moved, against the one before', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await makeReviewReading(rest.id, 40, ago(300 * MINUTE));
    await makeReviewReading(rest.id, 40, ago(200 * MINUTE));
    await makeReviewReading(rest.id, 42, ago(100 * MINUTE));
    await makeReviewReading(rest.id, 43, ago(50 * MINUTE));

    const items = await recentActivity(rest.id);

    expect(items.map((i) => i.kind)).toEqual(['review', 'review']);
    expect(items[0].detail).toMatch(/43.*42/);
    expect(items[1].detail).toMatch(/42.*40/);
    // One review and two are told apart.
    expect(items[1].title).toContain('2');
    expect(items[0].title).not.toContain('2');
  });

  test('keeps the newest six across every kind', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    for (let i = 0; i < 9; i++) {
      await makeCustomer(rest.id, { name: `Guest ${i}`, createdAt: ago((100 - i) * MINUTE) });
    }
    await makeReviewReading(rest.id, 10, ago(500 * MINUTE));
    await makeReviewReading(rest.id, 11, ago(MINUTE));

    const items = await recentActivity(rest.id);

    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[0].kind).toBe('review');
    expect(items.slice(1).map((i) => i.detail.split(',')[0])).toEqual([
      'Guest 8',
      'Guest 7',
      'Guest 6',
      'Guest 5',
      'Guest 4'
    ]);
  });

  test('is empty for a restaurant with nothing yet, and never reads another', async ({
    db: _db
  }) => {
    const mine = await makeRestaurant();
    await makeCustomer((await makeRestaurant()).id);

    expect(await recentActivity(mine.id)).toEqual([]);
  });
});

describe('demoActivity', () => {
  test('shows only sample entries to a visitor who has not signed up', async ({ db: _db }) => {
    const rest = await makeRestaurant({ isDemo: true });

    const items = await demoActivity(rest.id, undefined);
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(ACTIVITY_LIMIT);
    expect(items.some((i) => i.id.startsWith('you-'))).toBe(false);
  });

  test('puts the visitor’s own real events first, newest first, and nobody else’s', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant({ isDemo: true, redemption: 'both' });
    const { campaign } = await makeWelcome(rest.id);
    const scope = { restaurantId: rest.id, campaignId: campaign.id };
    const visitor = await makeCustomer(rest.id, { name: 'Sam', createdAt: ago(30 * MINUTE) });
    const own = await makeOffer(
      { ...scope, customerId: visitor.id },
      { description: 'A free tiramisù', clickedAt: ago(10 * MINUTE) }
    );
    const stranger = await makeCustomer(rest.id, { name: 'Stranger' });
    await makeOffer({ ...scope, customerId: stranger.id }, { clickedAt: new Date() });

    const items = await demoActivity(rest.id, own.token);

    expect(items.slice(0, 2).map((i) => [i.id, i.age])).toEqual([
      ['you-click', '10 minutes ago'],
      ['you-signup', '30 minutes ago']
    ]);
    expect(items[0].detail).toContain('A free tiramisù');
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items.some((i) => i.detail.includes('Stranger'))).toBe(false);
  });

  test('ignores a token from another restaurant', async ({ db: _db }) => {
    const demo = await makeRestaurant({ isDemo: true });
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const real = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    expect(await demoActivity(demo.id, real.token)).toEqual(await demoActivity(demo.id, undefined));
  });
});

describe('restaurantActivity', () => {
  test('counts signups and link clicks from every campaign, and dates the newest signup', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    const first = await makeCustomer(rest.id);
    const second = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: first.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: second.id, campaignId: broadcast.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: second.id, campaignId: campaign.id });

    const activity = (await restaurantActivity()).get(rest.id);

    expect(activity).toMatchObject({ vips: 2, clicks: 2, lastSignup: 'just now' });
    expect(activity?.lastSignupAgeSeconds).toBeLessThan(60);
  });

  test('keeps each restaurant’s numbers to itself, reads only the ones asked for, and leaves out one with no guests', async ({
    db
  }) => {
    const busy = await makeRestaurant();
    const quiet = await makeRestaurant();
    const other = await makeRestaurant();
    const empty = await makeRestaurant();
    const { campaign } = await makeWelcome(busy.id);
    const guest = await makeCustomer(busy.id);
    await makeOffer(
      { restaurantId: busy.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    await makeCustomer(quiet.id);
    await makeCustomer(other.id);

    const all = await restaurantActivity();
    expect(all.get(busy.id)).toMatchObject({ vips: 1, clicks: 1 });
    expect(all.get(quiet.id)).toMatchObject({ vips: 1, clicks: 0 });
    expect(all.has(empty.id)).toBe(false);

    const asked = await restaurantActivity({ ids: [busy.id, quiet.id] });
    expect([...asked.keys()].sort()).toEqual([busy.id, quiet.id].sort());

    // `offer.customerId` cascades, so no restaurant holds clicks but no guests.
    await db.delete(customer);
    expect((await restaurantActivity()).size).toBe(0);
  });

  test('gives a seven-day signup series, zero-filled, with today last', async ({ db: _db }) => {
    // UTC so "three days ago" is exactly 72 hours; a DST zone flakes twice a year.
    const rest = await makeRestaurant({ timezone: 'UTC' });
    const now = new Date();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: ago(3 * DAY, now) });
    await makeCustomer(rest.id, { createdAt: ago(3 * DAY, now) });
    await makeCustomer(rest.id, { createdAt: ago(20 * DAY, now) });

    const activity = (await restaurantActivity({ now })).get(rest.id);
    expect(activity).toMatchObject({ vips: 4, signupDays: [0, 0, 0, 2, 0, 0, 1] });
  });

  test('buckets a signup by the restaurant’s own local day, not by UTC', async ({ db: _db }) => {
    const now = new Date('2026-08-30T12:00:00Z');
    const dinner = ago(10 * HOUR, now);
    const utc = await makeRestaurant({ timezone: 'UTC' });
    const newYork = await makeRestaurant({ timezone: 'America/New_York' });
    await makeCustomer(utc.id, { createdAt: dinner });
    await makeCustomer(newYork.id, { createdAt: dinner });

    const activity = await restaurantActivity({ now });
    expect(activity.get(utc.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(activity.get(newYork.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 1, 0]);
  });
});
