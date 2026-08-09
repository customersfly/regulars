import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { automationStats } from './campaign-stats';

/**
 * One campaign's own numbers.
 *
 * Two things are worth pinning: that the scope really is the campaign rather
 * than the restaurant, and that a redemption lands on the day it happened
 * *where the restaurant is*.
 */

describe('automationStats', () => {
  beforeEach(resetDb);

  it('counts only this campaign’s offers', async () => {
    // A broadcast mints offers against the same restaurant. Unscoped, the
    // welcome page would report the restaurant's total and read high.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    const c = await makeCustomer(rest.id);

    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: c.id, campaignId: broadcast.id },
      { redeemedAt: new Date() }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    expect(stats.issued).toBe(2);
    expect(stats.redeemed).toBe(1);
    expect(stats.rate).toBe(0.5);
  });

  it('reports no rate rather than 0% before anything has been issued', async () => {
    // "0%" reads as "this is not working". "—" reads as "this has not run yet",
    // which is the true statement about a campaign with no offers.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    expect(stats).toMatchObject({ issued: 0, redeemed: 0, rate: null, redemptions: [] });
  });

  it('prices redemptions with no check at the average, like the dashboard', async () => {
    // The arithmetic `dashboardHistory` uses, and it has to stay the same one:
    // two answers to "what did this earn?" on two pages of one dashboard is a
    // bug report, whichever is right.
    const rest = await makeRestaurant({ avgCheckCents: 4000 });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    const c = await makeCustomer(rest.id);

    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 6200 }
    );
    // Redeemed, nobody rang it up — priced at the average.
    await makeOffer(
      { restaurantId: rest.id, customerId: b.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    // Never redeemed: earns nothing, and must not be priced at the average
    // either — an unredeemed offer is not a visit.
    await makeOffer({ restaurantId: rest.id, customerId: c.id, campaignId: welcome.id });

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    expect(stats.recordedCents).toBe(6200);
    expect(stats.estimatedCents).toBe(6200 + 4000);
  });

  it('reports only what was rung up when there is no average check', async () => {
    // With `avgCheckCents` at 0 there is nothing to estimate with, so the
    // headline collapses to the recorded figure rather than inventing one.
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 5100 }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: b.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    expect(stats.estimatedCents).toBe(5100);
    expect(stats.estimatedCents).toBe(stats.recordedCents);
  });

  it('buckets a redemption on the restaurant’s day, not UTC’s', async () => {
    // 11pm Friday in New York is Saturday 04:00 UTC. Grouped by UTC date it
    // lands on the owner's Saturday takings and Friday night — the busiest
    // shift of the week — is split down the middle.
    const rest = await makeRestaurant(); // America/New_York
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);

    // 02:00 UTC, which is 21:00 (EST) or 22:00 (EDT) the previous evening in
    // New York — the hour chosen so the local day is the day before the UTC
    // one in either season, rather than only half the year.
    const evening = new Date(Date.now() - 25 * 60 * 60 * 1000);
    evening.setUTCHours(2, 0, 0, 0);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { redeemedAt: evening }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    });

    const utcDay = evening.toISOString().slice(0, 10);
    const localDay = new Date(evening.getTime() - 86_400_000).toISOString().slice(0, 10);
    expect(stats.redemptions).toEqual([{ day: localDay, value: 1 }]);
    expect(stats.redemptions[0].day).not.toBe(utcDay);
  });
});
