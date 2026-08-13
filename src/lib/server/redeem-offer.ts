import { and, eq, gt, isNull, type SQL } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { campaign, customer, offer, restaurant } from '$lib/server/db/schema';
import { sendReviewRequestNow } from '$lib/server/sequence';

/**
 * The row shape both redemption surfaces look up: offer + restaurant +
 * customer, plus the issuing campaign's review-stage channels and type, which
 * is everything `sendReviewRequestNow` needs to decide whether and where the
 * inline review request goes.
 */
type RedeemableRow = Parameters<typeof sendReviewRequestNow>[0];

/**
 * The one lookup that feeds `redeemOffer`, shared by both surfaces; each
 * caller supplies only the predicate that names its credential — the staff
 * page's typed code, the guest page's URL token. The select's shape is owned
 * here because it exists for the review request this module sends: the stages
 * hang off the campaign that issued the offer (decisions.md §6), and
 * `sendReviewRequestNow` gates on the type and channels. The campaign join
 * cannot drop a row — `offer.campaign_id` is NOT NULL behind a foreign key —
 * and costs no extra round trip.
 */
export async function findRedeemableOffer(where: SQL) {
  const [row] = await db
    .select({
      offer,
      restaurant,
      customer,
      stageChannels: campaign.reviewChannels,
      campaignType: campaign.type
    })
    .from(offer)
    .innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(where)
    .limit(1);
  return row;
}

export type RedeemOutcome =
  | { ok: true; redeemedAt: Date }
  | { ok: false; reason: 'redeemed' | 'expired' };

/**
 * The user-facing shape of a refused redemption, worded once for both
 * surfaces: a guest's phone and the staff phone beside it must explain the
 * same state in the same words.
 */
export function redeemFailurePayload(reason: 'redeemed' | 'expired') {
  return {
    failedStatus: reason,
    message:
      reason === 'redeemed' ? 'This offer was already redeemed.' : 'This offer has expired.'
  };
}

/**
 * The redemption itself, shared by the staff `/redeem` action and the guest's
 * self-redeem on `/offer/[token]`. This module owns everything that must not
 * drift between the two — the lookup shape above, the atomic write, the honest
 * failure reason, its user-facing wording, and the inline review request.
 * Rate limiting, authorization and the response's final shape stay with each
 * caller, which is where they genuinely differ.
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
