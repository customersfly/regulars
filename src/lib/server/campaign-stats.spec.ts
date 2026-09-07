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
 * than the restaurant, and that a click lands on the day it happened *where
 * the restaurant is*.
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
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: c.id, campaignId: broadcast.id },
      { clickedAt: new Date() }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      redemption: rest.redemption
    });

    expect(stats.issued).toBe(2);
    expect(stats.clicked).toBe(1);
    expect(stats.redeemed).toBe(0);
    expect(stats.used).toBe(1);
    expect(stats.rate).toBe(0.5);
  });

  it('rates offers used through either door, each once', async () => {
    // Clicked, redeemed, both, neither: four offers, three used. The rate is
    // the share used, so a counter restaurant's rate is not stuck at zero and
    // a guest who did both is not counted twice.
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const where = async () => ({
      restaurantId: rest.id,
      customerId: (await makeCustomer(rest.id)).id,
      campaignId: welcome.id
    });
    await makeOffer(await where(), { clickedAt: new Date() });
    await makeOffer(await where(), { redeemedAt: new Date() });
    await makeOffer(await where(), { clickedAt: new Date(), redeemedAt: new Date() });
    await makeOffer(await where());

    const scope = { campaignId: welcome.id, timezone: rest.timezone };
    const stats = await automationStats({ ...scope, redemption: rest.redemption });

    expect(stats).toMatchObject({ issued: 4, clicked: 2, redeemed: 2, used: 3, rate: 0.75 });
    expect(stats.redemptions).toHaveLength(1);
    expect(stats.redemptions[0].value).toBe(2);

    // The rate is over the count the mode names, so the same rows read as a
    // click rate for an online restaurant and a redemption rate at a counter
    // — a restaurant switched between modes keeps its old door's stamps, and
    // they must not be counted under the new door's label.
    expect((await automationStats({ ...scope, redemption: 'online' })).rate).toBe(0.5);
    expect((await automationStats({ ...scope, redemption: 'in-store' })).rate).toBe(0.5);
  });

  it('reports no rate rather than 0% before anything has been issued', async () => {
    // "0%" reads as "this is not working". "—" reads as "this has not run yet",
    // which is the true statement about a campaign with no offers.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      redemption: rest.redemption
    });

    expect(stats).toMatchObject({
      issued: 0,
      clicked: 0,
      redeemed: 0,
      used: 0,
      rate: null,
      clicks: [],
      redemptions: []
    });
  });

  it('buckets a click on the restaurant’s day, not UTC’s', async () => {
    // 11pm Friday in New York is Saturday 04:00 UTC. Grouped by UTC date it
    // lands on the owner's Saturday and Friday night — the busiest shift of
    // the week — is split down the middle.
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
      { clickedAt: evening }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      redemption: rest.redemption
    });

    const utcDay = evening.toISOString().slice(0, 10);
    const localDay = new Date(evening.getTime() - 86_400_000).toISOString().slice(0, 10);
    expect(stats.clicks).toEqual([{ day: localDay, value: 1 }]);
    expect(stats.clicks[0].day).not.toBe(utcDay);
  });
});
