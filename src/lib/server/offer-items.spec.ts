import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeTemplate, makeWelcomedGuest } from '../../tests/support/seed';
import { customer, offerItem } from './db/schema';
import { stampClick } from './offer-doors';
import { chosenOf, ensureOfferItems, giftsToShow, listOfferItems } from './offer-items';

async function twoGiftOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({}, {}, {}, [
    { description: 'A free starter' },
    { description: 'A free dessert' }
  ]);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, welcome, cust, off };
}

describe('chosenOf and giftsToShow', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };

  it('reads the only gift of an offer of one as its answer, picked or not', () => {
    expect(chosenOf([a], null)).toBe(a);
    expect(giftsToShow([a], null)).toEqual([a]);
  });

  it('has no answer while a choice is still open', () => {
    expect(chosenOf([a, b], null)).toBeNull();
    expect(giftsToShow([a, b], null)).toEqual([a, b]);
  });

  it('shows the pick alone once there is one', () => {
    expect(chosenOf([a, b], 'b')).toBe(b);
    expect(giftsToShow([a, b], 'b')).toEqual([b]);
  });
});

describe('ensureOfferItems', () => {
  beforeEach(resetDb);

  it('tops up an offer still being chosen from', async () => {
    const { rest, off } = await twoGiftOffer();
    const drink = await makeTemplate(rest.id, { description: 'A drink on the house' });

    await ensureOfferItems(off.id, [
      {
        templateId: drink.id,
        position: 2,
        description: drink.description,
        promoCode: null,
        orderingUrl: null
      }
    ]);

    expect((await listOfferItems(off.id)).map((i) => i.description)).toEqual([
      'A free starter',
      'A free dessert',
      'A drink on the house'
    ]);
  });

  it('adds nothing once the guest has picked', async () => {
    // One welcome gift per guest: a new option under a gift already used would
    // be a second one.
    const { rest, off } = await twoGiftOffer();
    await stampClick(off.id, off.items[0].id);
    const drink = await makeTemplate(rest.id, { description: 'A drink on the house' });

    await ensureOfferItems(off.id, [
      {
        templateId: drink.id,
        position: 2,
        description: drink.description,
        promoCode: null,
        orderingUrl: null
      }
    ]);

    expect(await listOfferItems(off.id)).toHaveLength(2);
  });
});

describe('the pick’s foreign key', () => {
  beforeEach(resetDb);

  it('lets a guest be deleted with a picked offer, by cascade', async () => {
    // customer → offer → offer_item all cascade, and the offer points back at
    // one of its items. NO ACTION is checked at the end of the statement, when
    // the offer is already gone; RESTRICT would refuse the cascade.
    const { cust, off } = await twoGiftOffer();
    await stampClick(off.id, off.items[0].id);
    const db = await testDb();

    await db.delete(customer).where(eq(customer.id, cust.id));

    expect(await db.select().from(offerItem).where(eq(offerItem.offerId, off.id))).toEqual([]);
  });

  it('refuses to delete a picked gift out from under its offer', async () => {
    const { off } = await twoGiftOffer();
    await stampClick(off.id, off.items[0].id);
    const db = await testDb();

    await expect(db.delete(offerItem).where(eq(offerItem.id, off.items[0].id))).rejects.toThrow();
  });
});
