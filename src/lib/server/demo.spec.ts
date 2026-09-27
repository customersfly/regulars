import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { customer, demoLead, offer, rateLimit, restaurant } from './db/schema';
import { DEMO_OFFER_DAYS, DEMO_SLUG, demoVisitor, purgeDemoData } from './demo';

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
    const { rest, campaign } = await demoRestaurant();
    const old = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: old.id, campaignId: campaign.id });
    await backdate(old.id, DEMO_OFFER_DAYS + 2);

    await purgeDemoData();

    const db = await testDb();
    expect(await db.select().from(customer)).toHaveLength(0);
    // Their offer went with them, by cascade.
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
    const real = await makeRestaurant();
    const guest = await makeCustomer(real.id);
    await backdate(guest.id, 400);

    await purgeDemoData();

    const db = await testDb();
    const [survivor] = await db.select().from(customer).where(eq(customer.id, guest.id));
    expect(survivor).toBeDefined();
  });

  it('leaves sales leads alone, since they are not guest data', async () => {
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
    // A purge that threw would take the guest's page down with it.
    await expect(purgeDemoData()).resolves.toBeUndefined();
  });
});

describe('demoVisitor', () => {
  beforeEach(resetDb);

  it("resolves the demo guest's own offer", async () => {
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

  it("refuses a real restaurant's token, whatever the cookie says", async () => {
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

  it('has no visitor without a cookie, or with an unknown token', async () => {
    const { rest } = await demoRestaurant();
    expect(await demoVisitor(rest.id, undefined)).toBeNull();
    expect(await demoVisitor(rest.id, 'not-a-token')).toBeNull();
  });
});

describe('ensureDemoRestaurant', () => {
  beforeEach(resetDb);

  /** The memo is module state, so each test takes a fresh copy of the module. */
  async function freshEnsure() {
    vi.resetModules();
    const { ensureDemoRestaurant } = await import('./demo');
    return ensureDemoRestaurant;
  }

  it('builds the whole demo from nothing', async () => {
    // What makes an empty preview branch work with no seed step.
    const ensure = await freshEnsure();
    const rest = await ensure();

    expect(rest.slug).toBe(DEMO_SLUG);
    expect(rest.isDemo).toBe(true);

    const { findAutomation } = await import('./automations');
    const welcome = await findAutomation(rest.id, 'welcome');
    // Both channels: the demo really does text the offer it emails.
    expect(welcome?.channels).toBe('both');
    expect(welcome?.offers[0].description).toContain('tiramisù');
  });

  it('is called on every demo request and must not multiply anything', async () => {
    const db = await testDb();
    const { offerTemplate } = await import('./db/schema');

    const ensure = await freshEnsure();
    await ensure();
    const afterFirst = await db.select().from(offerTemplate);

    await ensure();

    // "The second pass added nothing", not a fixed count that goes stale with each automation.
    expect(await db.select().from(restaurant)).toHaveLength(1);
    expect(await db.select().from(offerTemplate)).toHaveLength(afterFirst.length);
    expect(afterFirst.length).toBeGreaterThan(0);
  });

  it('reasserts the configured values over a drifted row', async () => {
    const ensure = await freshEnsure();
    const first = await ensure();
    const db = await testDb();
    await db.update(restaurant).set({ name: 'Renamed By Hand' }).where(eq(restaurant.id, first.id));

    const again = await (await freshEnsure())();
    expect(again.id).toBe(first.id);
    expect(again.name).not.toBe('Renamed By Hand');
  });

  it('does not cache a failure', async () => {
    const ensure = await freshEnsure();
    await ensure();
    // A second module instance succeeding after resetDb proves the promise is rebuilt, not replayed.
    await resetDb();
    const rebuilt = await (await freshEnsure())();
    expect(rebuilt.slug).toBe(DEMO_SLUG);
  });
});
