import { eq, inArray } from 'drizzle-orm';
import { expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer, message, offer, offerItem, referralReward } from './db/schema.ts';
import { forgetGuest } from './guests.ts';

test('forgets a guest and everything that hangs off them, and only at their restaurant', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  const welcome = await makeCampaign(r);
  const referral = await makeCampaign(r, { type: 'referral' });
  const referrer = await makeCustomer(r);
  const guest = await makeCustomer(r, { referredByCustomerId: referrer.id });
  const friend = await makeCustomer(r, { referredByCustomerId: guest.id });
  const gift = await makeOffer(guest, welcome);
  await makeOfferItems(gift, [{ description: 'A free starter' }]);
  await makeMessage(guest, welcome, { offerId: gift.id });
  const [owed, earned] = await db()
    .insert(referralReward)
    .values([
      { restaurantId: r.id, campaignId: referral.id, referrerId: referrer.id, friendId: guest.id },
      { restaurantId: r.id, campaignId: referral.id, referrerId: guest.id, friendId: friend.id },
    ])
    .returning();
  const reward = await makeOffer(referrer, referral, { rewardId: owed.id });

  expect(await forgetGuest((await makeRestaurant()).id, guest.id), 'another restaurant').toBe(
    false,
  );
  expect(await forgetGuest(r.id, guest.id)).toBe(true);

  expect(await db().select().from(customer).where(eq(customer.id, guest.id))).toEqual([]);
  expect(
    await db()
      .select()
      .from(offer)
      .where(inArray(offer.id, [gift.id, reward.id])),
  ).toEqual([]);
  expect(await db().select().from(offerItem).where(eq(offerItem.offerId, gift.id))).toEqual([]);
  expect(await db().select().from(message).where(eq(message.customerId, guest.id))).toEqual([]);
  expect(
    await db()
      .select()
      .from(referralReward)
      .where(inArray(referralReward.id, [owed.id, earned.id])),
  ).toEqual([]);
  const [left] = await db().select().from(customer).where(eq(customer.id, friend.id));
  expect(left.referredByCustomerId).toBeNull();
});
