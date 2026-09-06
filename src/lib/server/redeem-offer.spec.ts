import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { offer } from './db/schema';
import { redeemOffer } from './redeem-offer';

/**
 * The one write behind "one-time use". Everything the offer page promises
 * about a second tap rests on the conditional UPDATE in here, so the
 * statement is exercised directly rather than through the page.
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

async function freshOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

describe('redeemOffer', () => {
  beforeEach(resetDb);

  it('stamps an unredeemed offer and hands back the instant it wrote', async () => {
    const off = await freshOffer();

    const result = await redeemOffer(off.id);

    expect(result.ok).toBe(true);
    const stored = await redeemedAtOf(off.id);
    expect(stored).toBeInstanceOf(Date);
    expect(result.ok && result.redeemedAt.getTime()).toBe(stored!.getTime());
  });

  it('refuses a second redemption and leaves the first stamp standing', async () => {
    const off = await freshOffer();
    await redeemOffer(off.id);
    const first = await redeemedAtOf(off.id);

    const again = await redeemOffer(off.id);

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

    const a = await redeemOffer(off.id);
    const b = await redeemOffer(off.id);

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

    expect((await redeemOffer(off.id)).ok).toBe(true);
  });

  it('does nothing for an id that names no offer', async () => {
    expect(await redeemOffer('no-such-offer')).toEqual({ ok: false, reason: 'redeemed' });
  });
});
