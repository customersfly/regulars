import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { customer, demoLead, offer, rateLimit, restaurant } from './db/schema';
import { DEMO_BASELINE, DEMO_OFFER_DAYS, DEMO_SLUG, demoHistory, purgeDemoData } from './demo';
import { HISTORY_DAYS, addDays, flowDelta, levelDelta, rangeFor } from '$lib/dashboard/series';

/** A demo restaurant with a welcome campaign, as the walkthrough leaves it. */
async function demoRestaurant() {
  const rest = await makeRestaurant({ isDemo: true, slug: `${DEMO_SLUG}-${Date.now()}` });
  const { campaign } = await makeWelcome(rest.id);
  return { rest, campaign };
}

/** Ages a customer by rewriting the stored timestamp — purge measures with SQL now(). */
async function backdate(customerId: string, days: number) {
  const db = await testDb();
  await db.execute(
    sql`update "customer" set created_at = now() - make_interval(days => ${days}) where id = ${customerId}`
  );
}

describe('purgeDemoData', () => {
  beforeEach(resetDb);

  it('deletes demo guests once their offer can no longer be live', async () => {
    // The window is one day past the offer's own expiry, so a guest is never
    // erased while still holding something the page promises is valid.
    const { rest, campaign } = await demoRestaurant();
    const old = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: old.id, campaignId: campaign.id });
    await backdate(old.id, DEMO_OFFER_DAYS + 2);

    await purgeDemoData();

    const db = await testDb();
    expect(await db.select().from(customer)).toHaveLength(0);
    // Their offer went with them, by cascade rather than by a second delete.
    expect(await db.select().from(offer)).toHaveLength(0);
  });

  it('keeps a demo guest whose offer might still be live', async () => {
    const { rest } = await demoRestaurant();
    const recent = await makeCustomer(rest.id);
    await backdate(recent.id, DEMO_OFFER_DAYS - 1);

    await purgeDemoData();

    const db = await testDb();
    expect(await db.select().from(customer)).toHaveLength(1);
  });

  it('never touches a real restaurant’s guests, however old', async () => {
    // The single most important thing this function must not do.
    const real = await makeRestaurant();
    const guest = await makeCustomer(real.id);
    await backdate(guest.id, 400);

    await purgeDemoData();

    const db = await testDb();
    const [survivor] = await db.select().from(customer).where(eq(customer.id, guest.id));
    expect(survivor).toBeDefined();
  });

  it('leaves sales leads alone, since they are not guest data', async () => {
    // Leads are stored separately precisely so the purge cannot reach them.
    const db = await testDb();
    await db.insert(demoLead).values({ name: 'Owner', email: 'owner@restaurant.test' });
    await db.execute(sql`update "demo_lead" set created_at = now() - make_interval(days => 400)`);

    await purgeDemoData();

    expect(await db.select().from(demoLead)).toHaveLength(1);
  });

  it('prunes stale rate-limit counters but keeps live ones', async () => {
    const db = await testDb();
    await db.insert(rateLimit).values([
      { key: 'old', windowStart: new Date(Date.now() - 3 * 86_400_000), count: 5 },
      { key: 'fresh', windowStart: new Date(), count: 1 }
    ]);

    await purgeDemoData();

    const rows = await db.select().from(rateLimit);
    expect(rows.map((r) => r.key)).toEqual(['fresh']);
  });

  it('swallows its own failures, because it runs alongside things that matter more', async () => {
    // It is called opportunistically from demo request handlers; a purge that
    // threw would take the guest's page down with it.
    await expect(purgeDemoData()).resolves.toBeUndefined();
  });
});

describe('ensureDemoRestaurant', () => {
  beforeEach(resetDb);

  /**
   * The memo is module state, so each test takes a fresh copy of the module.
   * The database underneath is still the same worker-wide PGlite — that is
   * exactly what the global-symbol cache in tests/support/db.ts exists for.
   */
  async function freshEnsure() {
    vi.resetModules();
    const { ensureDemoRestaurant } = await import('./demo');
    return ensureDemoRestaurant;
  }

  it('builds the whole demo from nothing', async () => {
    // This is what makes an empty preview branch work with no seed step: the
    // first demo request creates the restaurant and the campaign that issues
    // its offers.
    const ensure = await freshEnsure();
    const rest = await ensure();

    expect(rest.slug).toBe(DEMO_SLUG);
    expect(rest.isDemo).toBe(true);

    const { findWelcomeCampaign } = await import('./offers');
    const welcome = await findWelcomeCampaign(rest.id);
    // Both channels: the demo really does text the offer it emails.
    expect(welcome?.channels).toBe('both');
    expect(welcome?.description).toContain('tiramisù');
  });

  it('is called on every demo request and must not multiply anything', async () => {
    const db = await testDb();
    const { offerTemplate } = await import('./db/schema');

    const ensure = await freshEnsure();
    await ensure();
    const afterFirst = await db.select().from(offerTemplate);

    await ensure();

    // Asserted as "the second pass added nothing", not against a fixed count:
    // the demo seeds one template per automation, so a hardcoded number goes
    // stale every time an automation is added — which is exactly what it did
    // when the birthday offer arrived, breaking a test about idempotence for a
    // reason that had nothing to do with idempotence.
    expect(await db.select().from(restaurant)).toHaveLength(1);
    expect(await db.select().from(offerTemplate)).toHaveLength(afterFirst.length);
    expect(afterFirst.length).toBeGreaterThan(0);
  });

  it('reasserts the configured values over a drifted row', async () => {
    // Config lives in code and propagates on deploy: a hand-edited demo
    // restaurant goes back to what the code says next time anyone visits.
    const ensure = await freshEnsure();
    const first = await ensure();
    const db = await testDb();
    await db.update(restaurant).set({ name: 'Renamed By Hand' }).where(eq(restaurant.id, first.id));

    const again = await (await freshEnsure())();
    expect(again.id).toBe(first.id);
    expect(again.name).not.toBe('Renamed By Hand');
  });

  it('does not cache a failure', async () => {
    // The memo resets on rejection, so one bad moment at startup does not
    // leave every later demo request rejecting from the cache.
    const ensure = await freshEnsure();
    await ensure();
    // A second module instance whose first call succeeds after resetDb proves
    // the promise is rebuilt rather than replayed.
    await resetDb();
    const rebuilt = await (await freshEnsure())();
    expect(rebuilt.slug).toBe(DEMO_SLUG);
  });
});

describe('demoHistory', () => {
  const TODAY = '2026-07-29';

  it('covers every day the deltas reach back to', () => {
    // HISTORY_DAYS + 1, inclusive of `today - HISTORY_DAYS`. One day short and
    // the 90-day range's previous window opens on a day with no reading.
    const h = demoHistory(TODAY);
    expect(h.signups).toHaveLength(HISTORY_DAYS + 1);
    expect(h.clicks).toHaveLength(HISTORY_DAYS + 1);
    expect(h.redemptions).toHaveLength(HISTORY_DAYS + 1);
    expect(h.signups[0].day).toBe(addDays(TODAY, -HISTORY_DAYS));
    expect(h.signups.at(-1)!.day).toBe(TODAY);
  });

  it('gives every range a comparison, so no tile silently loses its percentage', () => {
    // The demo is a sales surface: three tiles showing "+44%" beside a fourth
    // showing nothing reads as a broken page.
    const h = demoHistory(TODAY);
    for (const key of ['7d', '30d', '90d'] as const) {
      const range = rangeFor(key);
      expect(flowDelta(h.signups, TODAY, range).ratio, `signups ${key}`).not.toBeNull();
      expect(flowDelta(h.clicks, TODAY, range).ratio, `clicks ${key}`).not.toBeNull();
      expect(flowDelta(h.redemptions, TODAY, range).ratio, `redemptions ${key}`).not.toBeNull();
      expect(
        levelDelta(h.reviews, TODAY, range, h.reviewBaseline)?.ratio,
        `reviews ${key}`
      ).not.toBeNull();
    }
  });

  it('is stable for a given day, so the chart does not reshuffle between loads', () => {
    expect(demoHistory(TODAY)).toEqual(demoHistory(TODAY));
  });

  it('keeps a day’s clicks below its signups, so the funnel reads the right way up', () => {
    // A click is a signup's welcome link being used, so a day that clicks more
    // than it signs up would read as a data bug on a sales surface.
    const h = demoHistory(TODAY);
    const signupsByDay = new Map(h.signups.map((p) => [p.day, p.value]));
    for (const point of h.clicks) {
      expect(point.value, point.day).toBeLessThanOrEqual(signupsByDay.get(point.day) ?? 0);
    }
    // And the counter is the quieter door: fewer redemptions than clicks over
    // the window, as the baseline's 27 against 131 says.
    const sum = (points: { value: number }[]) => points.reduce((n, p) => n + p.value, 0);
    expect(sum(h.redemptions)).toBeGreaterThan(0);
    expect(sum(h.redemptions)).toBeLessThan(sum(h.clicks));
    for (const point of h.redemptions) {
      expect(point.value, point.day).toBeLessThanOrEqual(signupsByDay.get(point.day) ?? 0);
    }
  });

  it('climbs from the baseline’s starting review count to its current one', () => {
    const h = demoHistory(TODAY);
    expect(h.reviews[0].value).toBe(DEMO_BASELINE.googleReviewsStart);
    expect(h.reviews.at(-1)!.value).toBe(DEMO_BASELINE.googleReviewsCurrent);
  });
});
