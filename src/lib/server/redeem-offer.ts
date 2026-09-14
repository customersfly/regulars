import { and, eq, isNull, or } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import { itemBelongsTo } from './offer-items';

export type RedeemOutcome =
  { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' | 'chosen' };

/**
 * Marks one gift of an offer redeemed in store, exactly once — and makes it the
 * guest's pick.
 *
 * One-time use and the pick are the same conditional UPDATE: it lands only
 * while the offer is unredeemed **and** either unpicked or already picked this
 * gift. Two taps a millisecond apart produce one stamp and one refusal,
 * whichever order the database takes them in, and a tap on the starter after
 * the dessert was picked online is refused the same way.
 *
 * Nothing else happens in here, deliberately. The old redemption sent the
 * review request inline and awaited it (decisions.md §29); the request is the
 * hourly sequence's job now, keyed on the earlier of the two engagement
 * signals (`engagedAt` in sending.ts). Keeping this to the one write is what
 * lets the offer page answer in the time a tap deserves.
 *
 * Reports the real reason on refusal by re-reading: the caller's snapshot is
 * from before the update, so in a race the loser's row still looks open. The
 * read happens only on the refusal path.
 */
export async function redeemOffer(offerId: string, itemId: string): Promise<RedeemOutcome> {
  // The app's clock, not the database's: the page turns this into an *age*
  // against the same clock, so a skew between worker and database would
  // distort the countdown staff are watching.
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
export const CHOICE_REFUSED = "You've already picked a different gift — it's the one shown here.";
