import { and, eq, isNull, or } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import { itemBelongsTo } from './offer-items';

export type RedeemOutcome =
  { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' | 'chosen' };

/**
 * Marks one gift of an offer redeemed in store, exactly once, and makes it the
 * guest's pick. One conditional UPDATE (neon-http has no transactions): it lands
 * only while the offer is unredeemed and either unpicked or picked this gift.
 * Nothing else happens here; the review request is the hourly job's.
 * On refusal the row is re-read, since the caller's snapshot predates the race.
 */
export async function redeemOffer(offerId: string, itemId: string): Promise<RedeemOutcome> {
  // The app's clock: the page turns this into an age against the same clock.
  const redeemedAt = new Date();
  const updated = await db
    .update(offer)
    .set({ redeemedAt, chosenItemId: itemId })
    .where(
      and(
        eq(offer.id, offerId),
        isNull(offer.redeemedAt),
        or(isNull(offer.chosenItemId), eq(offer.chosenItemId, itemId)),
        itemBelongsTo(itemId)
      )
    )
    .returning({ id: offer.id });

  if (updated.length > 0) return { ok: true, redeemedAt };

  const [row] = await db
    .select({ chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  const pickedAnother = row?.chosenItemId != null && row.chosenItemId !== itemId;
  return { ok: false, reason: pickedAnother ? 'chosen' : 'redeemed' };
}

/** The refusals' wording, once, for every surface that shows them. */
export const REDEEM_REFUSED = 'This gift has already been redeemed.';
export const CHOICE_REFUSED = "You've already picked a different gift. It's the one shown here.";
