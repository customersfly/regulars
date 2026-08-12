import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';
import { sendReviewRequestNow } from '$lib/server/sequence';

/**
 * The row shape both redemption surfaces look up: offer + restaurant +
 * customer, plus the issuing campaign's review-stage channels and type, which
 * is everything `sendReviewRequestNow` needs to decide whether and where the
 * inline review request goes.
 */
type RedeemableRow = Parameters<typeof sendReviewRequestNow>[0];

export type RedeemOutcome =
  | { ok: true; redeemedAt: Date }
  | { ok: false; reason: 'redeemed' | 'expired' };

/**
 * The redemption itself, shared by the staff `/redeem` action and the guest's
 * self-redeem on `/offer/[token]`. Owns exactly the trio that must not drift
 * between the two: the atomic write, the honest failure reason, and the inline
 * review request. Lookup, rate limiting, authorization and response shaping
 * stay with each caller.
 */
export async function redeemOffer(row: RedeemableRow, origin: string): Promise<RedeemOutcome> {
  // One-time redemption enforced at the database level: a conditional
  // UPDATE that only lands if the offer is still unredeemed and unexpired
  // (neon-http has no interactive transactions — this is the atomic path).
  const redeemedAt = new Date();
  const updated = await db
    .update(offer)
    .set({ redeemedAt })
    .where(
      and(eq(offer.id, row.offer.id), isNull(offer.redeemedAt), gt(offer.expiresAt, new Date()))
    )
    .returning({ id: offer.id });

  if (updated.length === 0) {
    // Re-read to report the real reason: the caller's snapshot is from before
    // the update, so in a redeem race the loser's `row` still looks valid.
    const [fresh] = await db
      .select({ redeemedAt: offer.redeemedAt })
      .from(offer)
      .where(eq(offer.id, row.offer.id))
      .limit(1);
    const alreadyRedeemed = (fresh ?? row.offer).redeemedAt !== null;
    return { ok: false, reason: alreadyRedeemed ? 'redeemed' : 'expired' };
  }

  // Past the guard above, so only the request that actually redeemed the
  // offer sends: the loser of a redeem race mails nobody.
  //
  // Awaited, like the welcome send at signup, and for the same reason —
  // handing this to a background task would buy back a few hundred
  // milliseconds and give up ever knowing whether it went out. It never
  // throws: the redemption is already written and already succeeded, and a
  // message is not worth failing it over.
  //
  // The claim inside is what stops the hourly backstop sending a second copy;
  // nothing about the timing of the two is doing that work.
  await sendReviewRequestNow({ ...row, offer: { ...row.offer, redeemedAt } }, origin);
  return { ok: true, redeemedAt };
}
