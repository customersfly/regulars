import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { makeTemplate, makeWelcomedGuest, makeWelcomedOffer } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { offer } from './db/schema';
import {
  chosenOf,
  ensureOfferItems,
  giftsToShow,
  issueOrAdopt,
  listOfferItems,
  type PlannedItem
} from './offer-items';

// The foreign keys between an offer and its gifts are in db/constraints.spec.ts.

const TWO_GIFTS = [{ description: 'A free starter' }, { description: 'A free dessert' }];

const planned = (items: { id: string; description: string }[], from = 0): PlannedItem[] =>
  items.map((item, i) => ({
    templateId: item.id,
    position: from + i,
    description: item.description,
    promoCode: null,
    orderingUrl: null
  }));

describe('issueOrAdopt', () => {
  test('issues one offer with its gifts, and the request racing it adopts that offer', async ({
    db
  }) => {
    const { rest, cust, welcome, offers } = await makeWelcomedGuest({}, {}, {}, TWO_GIFTS);
    const target = { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id };
    const holder = async () => {
      const [row] = await db
        .select({ id: offer.id })
        .from(offer)
        .where(and(eq(offer.customerId, cust.id), eq(offer.campaignId, welcome.id)));
      return row?.id;
    };

    // Two signups for one guest at once: `offer_customer_active_uq` answers the
    // race, so the loser's insert does nothing and it adopts the winner's offer.
    const results = await Promise.all([
      issueOrAdopt(target, planned(offers), holder),
      issueOrAdopt(target, planned(offers), holder)
    ]);

    const created = results.flatMap((r) => ('created' in r ? [r.created] : []));
    const adopted = results.flatMap((r) => ('adopted' in r ? [r.adopted] : []));
    expect(created).toHaveLength(1);
    expect(created[0].items.map((i) => i.description)).toEqual([
      'A free starter',
      'A free dessert'
    ]);
    expect(adopted).toEqual([created[0].id]);
    expect(await db.select().from(offer).where(eq(offer.customerId, cust.id))).toHaveLength(1);
  });

  it('refuses to issue an offer with no gifts, which would be a dead link', async () => {
    const target = { restaurantId: 'r', customerId: 'c', campaignId: 'w' };
    await expect(issueOrAdopt(target, [], async () => undefined)).rejects.toThrow(
      /at least one gift/
    );
  });
});

describe('chosenOf and giftsToShow', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };

  it('answer with the only gift or the pick, and show every gift only while the choice is open', () => {
    const cases = [
      // [gifts, picked, the answer, what the guest is shown]
      [[a], null, a, [a]],
      [[a, b], null, null, [a, b]],
      [[a, b], 'b', b, [b]]
    ] as const;
    for (const [items, picked, chosen, shown] of cases) {
      expect(chosenOf([...items], picked)).toBe(chosen);
      expect(giftsToShow([...items], picked)).toEqual(shown);
    }
  });
});

describe('ensureOfferItems', () => {
  test('tops up an offer still being chosen from', async ({ db: _db }) => {
    const { rest, off } = await makeWelcomedOffer({}, {}, {}, {}, TWO_GIFTS);
    const drink = await makeTemplate(rest.id, { description: 'A drink on the house' });

    await ensureOfferItems(off.id, planned([drink], 2));

    expect((await listOfferItems(off.id)).map((i) => i.description)).toEqual([
      'A free starter',
      'A free dessert',
      'A drink on the house'
    ]);
  });

  test('adds nothing once the guest has picked', async ({ db: _db }) => {
    // One welcome gift per guest: a new option under a gift already used would
    // be a second one.
    const { rest, off } = await makeWelcomedOffer({ pick: 0 }, {}, {}, {}, TWO_GIFTS);
    const drink = await makeTemplate(rest.id, { description: 'A drink on the house' });

    await ensureOfferItems(off.id, planned([drink], 2));

    expect(await listOfferItems(off.id)).toHaveLength(2);
  });
});
