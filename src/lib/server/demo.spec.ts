import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { ago, DAY } from '../../tests/support/clock';
import { rewind } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { customer, demoLead, offer, offerTemplate, rateLimit, restaurant } from './db/schema';
import { findAutomation } from './automations';
import {
  DEMO_RETENTION_DAYS,
  DEMO_SLUG,
  demoVisitor,
  ensureDemoRestaurant,
  forgetDemoRestaurant,
  purgeDemoData
} from './demo';

/** A demo restaurant with a welcome campaign, as the walkthrough leaves it. */
async function demoRestaurant() {
  const rest = await makeRestaurant({ isDemo: true, slug: `${DEMO_SLUG}-${Date.now()}` });
  const { campaign } = await makeWelcome(rest.id);
  return { rest, campaign };
}

/** A guest of `restaurantId` who joined `days` ago. The purge measures with SQL now(). */
async function guestFrom(restaurantId: string, days: number) {
  const guest = await makeCustomer(restaurantId);
  await rewind(customer, customer.createdAt, guest.id, days * DAY);
  return guest;
}

describe('purgeDemoData', () => {
  test('deletes demo guests past the retention window, with their offers, and keeps the rest', async ({
    db
  }) => {
    const { rest, campaign } = await demoRestaurant();
    const old = await guestFrom(rest.id, DEMO_RETENTION_DAYS + 1);
    await makeOffer({ restaurantId: rest.id, customerId: old.id, campaignId: campaign.id });
    const recent = await guestFrom(rest.id, DEMO_RETENTION_DAYS - 1);

    await purgeDemoData();

    expect((await db.select().from(customer)).map((c) => c.id)).toEqual([recent.id]);
    // The old guest's offer went with them, by cascade.
    expect(await db.select().from(offer)).toEqual([]);
  });

  test('never touches a real restaurant’s guests, however old', async ({ db }) => {
    const real = await makeRestaurant();
    const guest = await guestFrom(real.id, 400);

    await purgeDemoData();

    expect(await db.select().from(customer).where(eq(customer.id, guest.id))).toHaveLength(1);
  });

  test('leaves sales leads alone, since they are not guest data', async ({ db }) => {
    const [lead] = await db
      .insert(demoLead)
      .values({ name: 'Owner', email: 'owner@restaurant.test' })
      .returning();
    await rewind(demoLead, demoLead.createdAt, lead.id, 400 * DAY);

    await purgeDemoData();

    expect(await db.select().from(demoLead)).toHaveLength(1);
  });

  test('prunes stale rate-limit counters but keeps live ones', async ({ db }) => {
    await db.insert(rateLimit).values([
      { key: 'old', windowStart: ago(3 * DAY), count: 5 },
      { key: 'fresh', windowStart: new Date(), count: 1 }
    ]);

    await purgeDemoData();

    expect((await db.select().from(rateLimit)).map((r) => r.key)).toEqual(['fresh']);
  });
});

describe('demoVisitor', () => {
  test("resolves the demo guest's own offer", async ({ db: _db }) => {
    const { rest, campaign } = await demoRestaurant();
    const cust = await makeCustomer(rest.id, { name: 'Sofia Rossi' });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: campaign.id
    });

    const visitor = await demoVisitor(rest.id, off.token);

    expect(visitor).toMatchObject({ token: off.token, name: 'Sofia Rossi' });
    expect(visitor?.items.length).toBeGreaterThan(0);
  });

  test("refuses a real restaurant's token, whatever the cookie says", async ({ db: _db }) => {
    // The cookie is the visitor's to edit. A forwarded /go link must not turn
    // into the guest's name and unsubscribe credential on a public demo page.
    const { rest: demo } = await demoRestaurant();
    const real = await makeRestaurant();
    const { campaign } = await makeWelcome(real.id);
    const guest = await makeCustomer(real.id);
    const off = await makeOffer({
      restaurantId: real.id,
      customerId: guest.id,
      campaignId: campaign.id
    });

    expect(await demoVisitor(demo.id, off.token)).toBeNull();
  });

  test('has no visitor without a cookie, or with an unknown token', async ({ db: _db }) => {
    const { rest } = await demoRestaurant();
    expect(await demoVisitor(rest.id, undefined)).toBeNull();
    expect(await demoVisitor(rest.id, 'not-a-token')).toBeNull();
  });
});

describe('ensureDemoRestaurant', () => {
  /** The memo is module state; each call here starts without one. */
  function freshEnsure() {
    forgetDemoRestaurant();
    return ensureDemoRestaurant();
  }

  test('builds the whole demo from nothing, and multiplies nothing on the next request', async ({
    db
  }) => {
    // What makes an empty preview branch work with no seed step.
    const rest = await freshEnsure();

    expect(rest).toMatchObject({ slug: DEMO_SLUG, isDemo: true });
    const welcome = await findAutomation(rest.id, 'welcome');
    // Both channels: the demo really does text the offer it emails.
    expect(welcome?.channels).toBe('both');
    expect(welcome?.offers.length).toBeGreaterThan(0);
    const offers = await db.select().from(offerTemplate);

    // Called on every demo request. "The second pass added nothing", not a
    // fixed count that goes stale with each automation.
    await freshEnsure();

    expect(await db.select().from(restaurant)).toHaveLength(1);
    expect(await db.select().from(offerTemplate)).toHaveLength(offers.length);
  });

  test('reasserts the configured values over a drifted row', async ({ db }) => {
    const first = await freshEnsure();
    await db.update(restaurant).set({ name: 'Renamed By Hand' }).where(eq(restaurant.id, first.id));

    const again = await freshEnsure();

    expect(again.id).toBe(first.id);
    expect(again.name).not.toBe('Renamed By Hand');
  });
});
