import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { modeOf } from '$lib/redemption';
import { automationStats, offerStats } from './campaign-stats';
import { retireAutomationTemplate } from './offers';

describe('automationStats', () => {
  beforeEach(resetDb);

  it('counts only this campaign’s offers', async () => {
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
      redemption: modeOf(rest.redemption)
    });

    expect(stats.issued).toBe(2);
    expect(stats.clicked).toBe(1);
    expect(stats.redeemed).toBe(0);
    expect(stats.used).toBe(1);
    expect(stats.rate).toBe(0.5);
  });

  it('rates offers used through either door, each once', async () => {
    // Clicked, redeemed, both, neither: four offers, three used.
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
    const stats = await automationStats({ ...scope, redemption: modeOf(rest.redemption) });

    expect(stats).toMatchObject({ issued: 4, clicked: 2, redeemed: 2, used: 3, rate: 0.75 });
    expect(stats.redemptions).toHaveLength(1);
    expect(stats.redemptions[0].value).toBe(2);

    // The rate is over the count the mode names: a restaurant switched between
    // modes keeps its old door's stamps.
    expect((await automationStats({ ...scope, redemption: 'online' })).rate).toBe(0.5);
    expect((await automationStats({ ...scope, redemption: 'in-store' })).rate).toBe(0.5);
  });

  it('reports no rate rather than 0% before anything has been issued', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      redemption: modeOf(rest.redemption)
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
    const rest = await makeRestaurant(); // America/New_York
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);

    // 02:00 UTC is the previous evening in New York in either season.
    const evening = new Date(Date.now() - 25 * 60 * 60 * 1000);
    evening.setUTCHours(2, 0, 0, 0);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { clickedAt: evening }
    );

    const stats = await automationStats({
      campaignId: welcome.id,
      timezone: rest.timezone,
      redemption: modeOf(rest.redemption)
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
    redemption: modeOf(rest.redemption)
  });

  it('counts each offer as a choice given and a choice taken', async () => {
    // A picked the dessert and B has not picked yet.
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
    // A rate that counted the only gift as picked would be 100% on day one.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id });

    const [row] = await offerStats(scopeFor(rest, welcome.id));

    expect([row.issued, row.used, row.rate]).toEqual([1, 0, 0]);
  });

  it('lists an offer that has issued nothing, with no rate', async () => {
    const { rest, welcome } = await twoOffers();

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.issued === 0 && r.rate === null)).toBe(true);
  });

  it('keeps a retired offer’s history and drops one that never sent', async () => {
    // Three, because retiring the last active offer is refused.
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

    // The live one, then the retired one with gifts behind it.
    expect(rows.map((r) => r.description)).toEqual(['A drink on the house', 'A free starter']);
    expect(rows[0].retiredAt).toBeNull();
    expect(rows[1].retiredAt).toBeInstanceOf(Date);
  });

  it('rates each offer by the door the restaurant has', async () => {
    // A counter restaurant's rate is over redemptions, so a click alone is not use.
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
