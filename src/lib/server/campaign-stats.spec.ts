import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { automationStats, offerStats } from './campaign-stats';
import { retireAutomationTemplate } from './offers';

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

describe('offerStats', () => {
  beforeEach(resetDb);

  /** A welcome set of two. */
  async function twoOffers(over: Parameters<typeof makeRestaurant>[0] = {}) {
    const rest = await makeRestaurant(over);
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    return { rest, welcome, templates };
  }

  const scopeFor = (rest: { timezone: string; redemption: string }, campaignId: string) => ({
    campaignId,
    timezone: rest.timezone,
    redemption: rest.redemption
  });

  it('counts each offer as a choice given and a choice taken', async () => {
    // Both guests were offered both gifts; A picked the dessert and B has not
    // picked yet. So each offer was offered twice, and only the dessert taken.
    const { rest, welcome } = await twoOffers();
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { clickedAt: new Date(), pick: 1 }
    );
    await makeOffer({ restaurantId: rest.id, customerId: b.id, campaignId: welcome.id });

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows.map((r) => [r.description, r.issued, r.used, r.clicked, r.rate])).toEqual([
      ['A free starter', 2, 0, 0, 0],
      ['A free dessert', 2, 1, 1, 0.5]
    ]);
  });

  it('adds up to the guests who used their welcome gift', async () => {
    const { rest, welcome } = await twoOffers();
    for (const pick of [0, 1, 1]) {
      const guest = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        { clickedAt: new Date(), pick }
      );
    }

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows.map((r) => r.used)).toEqual([1, 2]);
    expect(rows.reduce((sum, r) => sum + r.used, 0)).toBe(3);
  });

  it('counts no pick for an unused offer of one gift', async () => {
    // Its only gift is the answer when read, but nothing was taken until a door
    // was tapped — and a take-up rate that counted it would be 100% on day one.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id });

    const [row] = await offerStats(scopeFor(rest, welcome.id));

    expect([row.issued, row.used, row.rate]).toEqual([1, 0, 0]);
  });

  it('lists an offer that has issued nothing, with no rate', async () => {
    // An owner who just added one needs to see it in the list with a dash
    // rather than not at all. No rate against nothing: 0% would read as "this
    // is not working" rather than "this has not run yet".
    const { rest, welcome } = await twoOffers();

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.issued === 0 && r.rate === null)).toBe(true);
  });

  it('keeps a retired offer’s history and drops one that never sent', async () => {
    // Three, because retiring the last active offer is refused: an automation
    // that can issue nothing reads as absent.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' },
      { description: 'A drink on the house' }
    ]);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { clickedAt: new Date() },
      [{ templateId: templates[0].id }]
    );
    await retireAutomationTemplate(rest.id, welcome.id, templates[0].id);
    await retireAutomationTemplate(rest.id, welcome.id, templates[1].id);

    const rows = await offerStats(scopeFor(rest, welcome.id));

    // The live one, then the retired one with gifts behind it. The retired one
    // that never sent simply goes: there is no history to keep.
    expect(rows.map((r) => r.description)).toEqual(['A drink on the house', 'A free starter']);
    expect(rows[0].retiredAt).toBeNull();
    expect(rows[1].retiredAt).toBeInstanceOf(Date);
  });

  it('rates each offer by the door the restaurant has', async () => {
    // `usedFor`'s choice, per row: a counter restaurant's rate is over
    // redemptions, so a gift picked by a click but not redeemed is not use.
    const { rest, welcome } = await twoOffers({ redemption: 'in-store' });
    const a = await makeCustomer(rest.id);
    const b = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: a.id, campaignId: welcome.id },
      { clickedAt: new Date(), pick: 0 }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: b.id, campaignId: welcome.id },
      { redeemedAt: new Date(), pick: 1 }
    );

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows.map((r) => r.rate)).toEqual([0, 0.5]);
  });
});
