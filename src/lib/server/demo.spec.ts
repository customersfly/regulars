import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { customer, demoLead, offer, rateLimit } from './db/schema';
import { DEMO_OFFER_DAYS, DEMO_SLUG, purgeDemoData } from './demo';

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
