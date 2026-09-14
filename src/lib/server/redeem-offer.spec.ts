import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { offer } from './db/schema';
import { stampClick } from './offer-items';
import { redeemOffer } from './redeem-offer';

/**
 * The one write behind "one-time use" and the in-store pick. Everything the
 * offer page promises about a second tap — on the same gift or another — rests
 * on the conditional UPDATE in here, so it is exercised directly rather than
 * through the page.
 */

async function stampsOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ redeemedAt: offer.redeemedAt, chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, id))
    .limit(1);
  return row;
}

async function freshOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

/** A guest with two gifts to pick from. */
async function twoGiftOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' }, {}, {}, [
    { description: 'A free starter' },
    { description: 'A free dessert' }
  ]);
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

describe('redeemOffer', () => {
  beforeEach(resetDb);

  it('stamps an unredeemed gift, picks it, and hands back the instant it wrote', async () => {
    const off = await freshOffer();

    const result = await redeemOffer(off.id, off.items[0].id);

    expect(result.ok).toBe(true);
    const stored = await stampsOf(off.id);
    expect(stored.redeemedAt).toBeInstanceOf(Date);
    expect(result.ok && result.redeemedAt.getTime()).toBe(stored.redeemedAt!.getTime());
    expect(stored.chosenItemId).toBe(off.items[0].id);
  });

  it('refuses a second redemption and leaves the first stamp standing', async () => {
    const off = await freshOffer();
    await redeemOffer(off.id, off.items[0].id);
    const first = (await stampsOf(off.id)).redeemedAt;

    const again = await redeemOffer(off.id, off.items[0].id);

    expect(again).toEqual({ ok: false, reason: 'redeemed' });
    expect((await stampsOf(off.id)).redeemedAt).toEqual(first);
  });

  it('settles a race in the database: claim A, claim B, one wins', async () => {
    // PGlite is single-connection, so a genuine interleaving cannot be
    // reproduced here; the sequence is written out instead. Both requests
    // hold a snapshot from before either wrote, and the conditional UPDATE is
    // what decides it — not anything either request read.
    const off = await freshOffer();
    expect((await stampsOf(off.id)).redeemedAt).toBeNull(); // A's read
    expect((await stampsOf(off.id)).redeemedAt).toBeNull(); // B's read

    const a = await redeemOffer(off.id, off.items[0].id);
    const b = await redeemOffer(off.id, off.items[0].id);

    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, reason: 'redeemed' });
  });

  it('leaves a clicked offer redeemable on the gift that was clicked', async () => {
    // Ordering online first and redeeming in store later is two engagements
    // on one gift, and the ledger's once-only review ask is what makes that
    // safe (sequence.ts). Neither stamp spends the other.
    const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    expect((await redeemOffer(off.id, off.items[0].id)).ok).toBe(true);
  });

  it('refuses the other gift once one was picked online, and writes nothing', async () => {
    const off = await twoGiftOffer();
    const [starter, dessert] = off.items;
    expect(await stampClick(off.id, dessert.id)).toBe(true);

    expect(await redeemOffer(off.id, starter.id)).toEqual({ ok: false, reason: 'chosen' });
    expect(await stampsOf(off.id)).toEqual({ redeemedAt: null, chosenItemId: dessert.id });
  });

  it('refuses the other gift once one was redeemed, naming the pick as the reason', async () => {
    // "Already redeemed" would be wrong about the gift the guest just tapped:
    // it was never redeemed, it was not picked.
    const off = await twoGiftOffer();
    const [starter, dessert] = off.items;

    expect((await redeemOffer(off.id, starter.id)).ok).toBe(true);
    expect(await redeemOffer(off.id, dessert.id)).toEqual({ ok: false, reason: 'chosen' });
    expect((await stampsOf(off.id)).chosenItemId).toBe(starter.id);
  });

  it('refuses a gift that belongs to another offer', async () => {
    // The offer is named by the URL's token and the gift by the form body, so
    // the ownership check inside the write is what stops a posted id becoming
    // someone else's pick.
    const mine = await freshOffer();
    const theirs = await freshOffer();

    expect((await redeemOffer(mine.id, theirs.items[0].id)).ok).toBe(false);
    expect(await stampsOf(mine.id)).toEqual({ redeemedAt: null, chosenItemId: null });
    expect(await stampsOf(theirs.id)).toEqual({ redeemedAt: null, chosenItemId: null });
  });

  it('does nothing for an id that names no offer', async () => {
    expect(await redeemOffer('no-such-offer', 'no-such-item')).toEqual({
      ok: false,
      reason: 'redeemed'
    });
  });
});
