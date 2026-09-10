import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { offer, offerItem } from './db/schema';
import { redeemOffer } from './redeem-offer';

/**
 * The one write behind "one-time use". Everything the offer page promises
 * about a second tap rests on the conditional UPDATE in here, so the
 * statement is exercised directly rather than through the page.
 *
 * It works on a **gift**, and stamps the offer as a roll-up in the same
 * statement: a guest holding three gifts redeems each of them once, and the
 * offer's own stamp carries the first (decisions.md §52).
 */

async function redeemedAtOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, id))
    .limit(1);
  return row?.redeemedAt ?? null;
}

async function itemRedeemedAtOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ redeemedAt: offerItem.redeemedAt })
    .from(offerItem)
    .where(eq(offerItem.id, id))
    .limit(1);
  return row?.redeemedAt ?? null;
}

async function freshOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

/** A guest holding two gifts — the case the item-level stamp exists for. */
async function twoGiftOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' }, {}, {}, [
    { description: 'A free starter' },
    { description: 'A free dessert' }
  ]);
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

describe('redeemOffer', () => {
  beforeEach(resetDb);

  it('stamps an unredeemed gift and hands back the instant it wrote', async () => {
    const off = await freshOffer();

    const result = await redeemOffer(off.id, off.items[0].id);

    expect(result.ok).toBe(true);
    const stored = await redeemedAtOf(off.id);
    expect(stored).toBeInstanceOf(Date);
    expect(result.ok && result.redeemedAt.getTime()).toBe(stored!.getTime());
    // Both levels, from the one statement, at the same instant.
    expect((await itemRedeemedAtOf(off.items[0].id))?.getTime()).toBe(stored!.getTime());
  });

  it('refuses a second redemption and leaves the first stamp standing', async () => {
    const off = await freshOffer();
    await redeemOffer(off.id, off.items[0].id);
    const first = await redeemedAtOf(off.id);

    const again = await redeemOffer(off.id, off.items[0].id);

    expect(again).toEqual({ ok: false, reason: 'redeemed' });
    expect(await redeemedAtOf(off.id)).toEqual(first);
  });

  it('settles a race in the database: claim A, claim B, one wins', async () => {
    // PGlite is single-connection, so a genuine interleaving cannot be
    // reproduced here; the sequence is written out instead. Both requests
    // hold a snapshot from before either wrote, and the conditional UPDATE is
    // what decides it — not anything either request read.
    const off = await freshOffer();
    expect(await redeemedAtOf(off.id)).toBeNull(); // A's read
    expect(await redeemedAtOf(off.id)).toBeNull(); // B's read

    const a = await redeemOffer(off.id, off.items[0].id);
    const b = await redeemOffer(off.id, off.items[0].id);

    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, reason: 'redeemed' });
  });

  it('leaves a clicked offer redeemable — the doors are independent', async () => {
    // Ordering online first and redeeming in store later is two engagements
    // on one offer, and the ledger's once-only review ask is what makes that
    // safe (sequence.ts). Neither stamp spends the other.
    const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    expect((await redeemOffer(off.id, off.items[0].id)).ok).toBe(true);
  });

  it('spends one gift of a set and leaves the other redeemable', async () => {
    const off = await twoGiftOffer();
    const [first, second] = off.items;

    expect((await redeemOffer(off.id, first.id)).ok).toBe(true);
    expect((await redeemOffer(off.id, first.id)).ok).toBe(false);
    // The other gift is untouched: one-time use is per gift, which is the
    // whole reason the condition is on the item and not the offer.
    expect(await itemRedeemedAtOf(second.id)).toBeNull();
    expect((await redeemOffer(off.id, second.id)).ok).toBe(true);
  });

  it('keeps the offer’s own stamp at the first redemption', async () => {
    // The roll-up is what every counter and the review request's window read,
    // and "when did this guest engage" is the first time, not the last.
    const off = await twoGiftOffer();
    const first = await redeemOffer(off.id, off.items[0].id);
    expect(first.ok).toBe(true);
    const rolled = await redeemedAtOf(off.id);

    await redeemOffer(off.id, off.items[1].id);

    expect(await redeemedAtOf(off.id)).toEqual(rolled);
    expect(await itemRedeemedAtOf(off.items[1].id)).not.toEqual(rolled);
  });

  it('refuses a gift that belongs to another offer', async () => {
    // The offer is named by the URL's token and the gift by the form body, so
    // this pairing is what stops a posted id reaching someone else's gift.
    const mine = await freshOffer();
    const theirs = await freshOffer();

    expect(await redeemOffer(mine.id, theirs.items[0].id)).toEqual({
      ok: false,
      reason: 'redeemed'
    });
    expect(await itemRedeemedAtOf(theirs.items[0].id)).toBeNull();
    expect(await redeemedAtOf(mine.id)).toBeNull();
  });

  it('does nothing for an id that names no offer', async () => {
    expect(await redeemOffer('no-such-offer', 'no-such-item')).toEqual({
      ok: false,
      reason: 'redeemed'
    });
  });
});
