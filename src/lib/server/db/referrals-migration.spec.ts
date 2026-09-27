import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeReferral, makeRestaurant } from '../../../tests/support/seed';
import { ensureAutomations, findAutomation } from '../automations';
import { campaign, offerTemplate } from './schema';

// Migration 0037 gives every restaurant that exists when it runs the referral
// programme, ready but switched off. The test database is migrated empty, so those two
// statements never meet a row there; this runs them against some.

const SEED = readFileSync('drizzle/0037_referrals.sql', 'utf8')
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter((statement) => statement.startsWith('INSERT INTO'));

async function runSeed() {
  const db = await testDb();
  for (const statement of SEED) await db.execute(sql.raw(statement));
}

describe('the referral migration’s seed', () => {
  beforeEach(resetDb);

  it('is the two inserts this spec expects to find', () => {
    expect(SEED).toHaveLength(2);
    expect(SEED[0]).toContain('"campaign"');
    expect(SEED[1]).toContain('"offer_template"');
  });

  it('gives every real restaurant a programme paying $5 off $15, switched off, and the demo none', async () => {
    const one = await makeRestaurant();
    const two = await makeRestaurant();
    const demo = await makeRestaurant({ isDemo: true });

    await runSeed();

    for (const rest of [one, two]) {
      expect(await findAutomation(rest.id, 'referral')).toMatchObject({
        status: 'draft',
        channels: 'both',
        rewardCap: 5,
        offers: [expect.objectContaining({ description: '$5 off $15', promoCode: null })]
      });
    }
    expect(await findAutomation(demo.id, 'referral')).toBeUndefined();
  });

  it('can run twice, and leaves a programme that already exists alone', async () => {
    const rest = await makeRestaurant();
    await makeReferral(rest.id, { status: 'active', rewardCap: 9 }, [
      { description: 'A free dessert' }
    ]);

    await runSeed();
    await runSeed();

    expect(await findAutomation(rest.id, 'referral')).toMatchObject({
      status: 'active',
      rewardCap: 9,
      offers: [expect.objectContaining({ description: 'A free dessert' })]
    });
    const db = await testDb();
    expect(await db.select().from(campaign).where(eq(campaign.restaurantId, rest.id))).toHaveLength(
      1
    );
    // No second reward beside the owner's own.
    expect(
      await db.select().from(offerTemplate).where(eq(offerTemplate.restaurantId, rest.id))
    ).toHaveLength(1);
  });

  it('seeds the offer under the id the app derives, and a later ensure adds nothing', async () => {
    const rest = await makeRestaurant();
    await runSeed();

    await ensureAutomations(rest.id);

    const db = await testDb();
    const offers = await db
      .select({ id: offerTemplate.id, description: offerTemplate.description })
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    const found = await findAutomation(rest.id, 'referral');
    expect(offers).toEqual([{ id: `${found!.campaignId}-offer-1`, description: '$5 off $15' }]);
  });
});
