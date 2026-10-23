import { describe, expect } from 'vitest';
import { DAY, HOUR } from '../../tests/support/clock';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { modeOf } from '#lib/redemption.js';
import { automationStats, offerStats } from './campaign-stats';
import { retireOffer } from './automations';

// Which stamps count as used per door is use-rule.spec's table; these pin the
// scoping, the dating and the per-offer choice counts built on it.

const scopeFor = (rest: { timezone: string; redemption: string }, campaignId: string) => ({
  campaignId,
  timezone: rest.timezone,
  redemption: modeOf(rest.redemption)
});

describe('automationStats', () => {
  test('counts only this campaign’s offers', async ({ db: _db }) => {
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

    expect(await automationStats(scopeFor(rest, welcome.id))).toMatchObject({
      issued: 2,
      clicked: 1,
      redeemed: 0,
      used: 1,
      rate: 0.5
    });
  });

  test('reports no rate rather than 0% before anything has been issued', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);

    expect(await automationStats(scopeFor(rest, welcome.id))).toMatchObject({
      issued: 0,
      clicked: 0,
      redeemed: 0,
      used: 0,
      rate: null,
      clicks: [],
      redemptions: []
    });
  });

  test('buckets a click on the restaurant’s day, not UTC’s', async ({ db: _db }) => {
    const rest = await makeRestaurant(); // America/New_York
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    // 02:00 UTC is the previous evening in New York in either season.
    const evening = new Date(Date.now() - DAY - HOUR);
    evening.setUTCHours(2, 0, 0, 0);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { clickedAt: evening }
    );

    const stats = await automationStats(scopeFor(rest, welcome.id));

    const utcDay = evening.toISOString().slice(0, 10);
    const localDay = new Date(evening.getTime() - DAY).toISOString().slice(0, 10);
    expect(stats.clicks).toEqual([{ day: localDay, value: 1 }]);
    expect(stats.clicks[0].day).not.toBe(utcDay);
  });
});

describe('offerStats', () => {
  /** A welcome set of two. */
  async function twoOffers() {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    return { rest, welcome };
  }

  test('counts every offer given as a choice, and each pick once, adding up to the guests who used one', async ({
    db: _db
  }) => {
    const { rest, welcome } = await twoOffers();
    for (const pick of [0, 1, 1]) {
      const guest = await makeCustomer(rest.id);
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        { clickedAt: new Date(), pick }
      );
    }
    // Not picked yet: a choice given on both rows, taken on neither.
    const undecided = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: undecided.id, campaignId: welcome.id });

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows.map((r) => [r.description, r.issued, r.used, r.clicked, r.rate])).toEqual([
      ['A free starter', 4, 1, 1, 0.25],
      ['A free dessert', 4, 2, 2, 0.5]
    ]);
    expect(rows.reduce((sum, r) => sum + r.used, 0)).toBe(3);
  });

  test('rates each offer by the door the restaurant has', async ({ db: _db }) => {
    // The rule is use-rule.spec's; this pins that the figures pass the
    // restaurant's own doors. At a counter restaurant a click alone is not use.
    const rest = await makeRestaurant({ redemption: 'in-store' });
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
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

    expect((await offerStats(scopeFor(rest, welcome.id))).map((r) => r.rate)).toEqual([0, 0.5]);
    expect(await automationStats(scopeFor(rest, welcome.id))).toMatchObject({ used: 1, rate: 0.5 });
  });

  test('counts no pick for an unused offer of one gift', async ({ db: _db }) => {
    // A rate that counted the only gift as picked would be 100% on day one.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id });

    const [row] = await offerStats(scopeFor(rest, welcome.id));

    expect([row.issued, row.used, row.rate]).toEqual([1, 0, 0]);
  });

  test('lists an offer that has issued nothing, with no rate', async ({ db: _db }) => {
    const { rest, welcome } = await twoOffers();

    const rows = await offerStats(scopeFor(rest, welcome.id));

    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.issued === 0 && r.rate === null)).toBe(true);
  });

  test('keeps a retired offer’s history and drops one that never sent', async ({ db: _db }) => {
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
    await retireOffer(rest.id, 'welcome', templates[0].id);
    await retireOffer(rest.id, 'welcome', templates[1].id);

    const rows = await offerStats(scopeFor(rest, welcome.id));

    // The live one, then the retired one with gifts behind it.
    expect(rows.map((r) => r.description)).toEqual(['A drink on the house', 'A free starter']);
    expect(rows[0].retiredAt).toBeNull();
    expect(rows[1].retiredAt).toBeInstanceOf(Date);
  });
});
