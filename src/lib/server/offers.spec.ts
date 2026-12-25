import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { offer, offerItem } from './db/schema.ts';
import { campaignGifts, giftsOf, issueOffer, topUpOffer } from './offers.ts';

async function scene() {
  const r = await makeRestaurant();
  const welcome = await makeCampaign(r);
  const guest = await makeCustomer(r);
  await makeTemplate(r, { campaignId: welcome.id, position: 0, description: 'A free starter' });
  await makeTemplate(r, { campaignId: welcome.id, position: 1, description: 'A free dessert' });
  const target = { restaurantId: r.id, customerId: guest.id, campaignId: welcome.id };
  return { r, welcome, guest, target };
}

test('two issues for one send at once make one offer, which the second adopts', async ({
  db: _db,
}) => {
  const { welcome, target } = await scene();
  const templates = await campaignGifts(welcome.id);

  const [a, b] = await Promise.all([
    issueOffer(db(), { ...target, templates }),
    issueOffer(db(), { ...target, templates }),
  ]);

  expect([a.created, b.created].sort()).toEqual([false, true]);
  expect(a.offer.id).toBe(b.offer.id);
  expect(await db().select().from(offer)).toHaveLength(1);
  expect((await giftsOf(a.offer.id)).map((g) => g.description)).toEqual([
    'A free starter',
    'A free dessert',
  ]);
  await expect(issueOffer(db(), { ...target, runId: null, templates: [] })).rejects.toThrow();
});

test('new gifts join an offer only while nothing is picked, and a pick is all it shows', async ({
  db: _db,
}) => {
  const { r, welcome, target } = await scene();
  const first = await campaignGifts(welcome.id);
  const { offer: issued } = await issueOffer(db(), { ...target, templates: first.slice(0, 1) });

  await topUpOffer(db(), issued.id, first);
  await topUpOffer(db(), issued.id, first);
  const gifts = await giftsOf(issued.id);
  expect(gifts).toHaveLength(2);

  await db().update(offer).set({ chosenItemId: gifts[1].id }).where(eq(offer.id, issued.id));
  await makeTemplate(r, { campaignId: welcome.id, position: 2, description: 'A drink' });
  await topUpOffer(db(), issued.id, await campaignGifts(welcome.id));
  expect(await db().$count(offerItem, eq(offerItem.offerId, issued.id))).toBe(2);
  expect((await giftsOf(issued.id)).map((g) => g.description)).toEqual(['A free dessert']);
});
