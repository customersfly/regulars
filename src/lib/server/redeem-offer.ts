import { and, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';

export type RedeemOutcome = { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' };

/**
 * Marks an offer redeemed in store, exactly once.
 *
 * One-time use is enforced here and nowhere else: a conditional UPDATE that
 * lands only while `redeemed_at` is still null. neon-http has no interactive
 * transactions, so a read-then-write would be a race, and this single
 * statement is the atomic path — two taps a millisecond apart produce one
 * stamp and one refusal, whichever order the database takes them in.
 *
 * Nothing else happens in here, deliberately. The old redemption sent the
 * review request inline and awaited it (decisions.md §29); the request is the
 * hourly sequence's job now, keyed on the earlier of the two engagement
 * signals (`engagedAt` in sending.ts), and a redemption is just the second of
 * those signals landing. Keeping this to the one write is what lets the
 * offer page answer in the time a tap deserves.
 *
 * Reports the real reason on refusal by re-reading: the caller's snapshot is
 * from before the update, so in a redeem race the loser's row still looks
 * unredeemed. Today the only reason is "already redeemed" — offers never
 * expire (§40) — and the union is kept so a future reason lands on the
 * callers as a type error rather than a wrong sentence.
 */
export async function redeemOffer(offerId: string): Promise<RedeemOutcome> {
  const redeemedAt = new Date();
  const updated = await db
    .update(offer)
    .set({ redeemedAt })
    .where(and(eq(offer.id, offerId), isNull(offer.redeemedAt)))
    .returning({ id: offer.id });

  if (updated.length === 0) return { ok: false, reason: 'redeemed' };
  return { ok: true, redeemedAt };
}

/** The refusal's wording, once, for every surface that shows it. */
export const REDEEM_REFUSED = 'This gift has already been redeemed.';
