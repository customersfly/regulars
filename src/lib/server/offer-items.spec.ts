import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeTemplate, makeWelcomedGuest } from '../../tests/support/seed';
import { customer, offer, offerItem } from './db/schema';
import { chosenOf, ensureOfferItems, giftsToShow, listOfferItems, stampClick } from './offer-items';

/**
 * The pick: the first door a guest taps on any gift of their offer is the one
 * they take, and the offer is that gift from then on (decisions.md §52).
 */

async function stampsOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ clickedAt: offer.clickedAt, chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, id));
  return row;
}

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

describe('stampClick', () => {
  beforeEach(resetDb);

  it('picks the tapped gift and stamps the offer’s click in one write', async () => {
    const { off } = await twoGiftOffer();

    expect(await stampClick(off.id, off.items[1].id)).toBe(true);

    const stamps = await stampsOf(off.id);
    expect(stamps.chosenItemId).toBe(off.items[1].id);
    expect(stamps.clickedAt).toBeInstanceOf(Date);
  });

  it('accepts a repeat tap on the pick and keeps the first click', async () => {
    const { off } = await twoGiftOffer();
    await stampClick(off.id, off.items[1].id);
    const first = (await stampsOf(off.id)).clickedAt;

    expect(await stampClick(off.id, off.items[1].id)).toBe(true);
    expect((await stampsOf(off.id)).clickedAt).toEqual(first);
  });

  it('refuses the other gift after the pick', async () => {
    const { off } = await twoGiftOffer();
    await stampClick(off.id, off.items[1].id);

    expect(await stampClick(off.id, off.items[0].id)).toBe(false);
    expect((await stampsOf(off.id)).chosenItemId).toBe(off.items[1].id);
  });

  it('refuses a gift from another offer, and picks nothing on either', async () => {
    const mine = await twoGiftOffer();
    const theirs = await twoGiftOffer();

    expect(await stampClick(mine.off.id, theirs.off.items[0].id)).toBe(false);
    expect(await stampsOf(mine.off.id)).toEqual({ clickedAt: null, chosenItemId: null });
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
