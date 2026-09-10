import { redeemOfferItem, type RedeemOutcome } from './offer-items';

export type { RedeemOutcome };

/**
 * Marks one of an offer's gifts redeemed in store, exactly once.
 *
 * The write itself is `redeemOfferItem` in `offer-items.ts`, where the rest of
 * the item statements live — a conditional UPDATE on the gift, and the offer's
 * roll-up stamp in the same statement. This stays the name the offer page
 * imports, and carries the refusal's wording, because "redeem this gift" is
 * what the route is doing and the ledger of *why* it can be refused belongs
 * beside it.
 *
 * Scoped by both ids: the item must belong to this offer. The offer is named by
 * the URL's token and the item by the form body, so this is what stops a posted
 * id from another guest's offer being redeemed by whoever holds this link.
 */
export function redeemOffer(offerId: string, itemId: string): Promise<RedeemOutcome> {
  return redeemOfferItem(offerId, itemId);
}

/** The refusal's wording, once, for every surface that shows it. */
export const REDEEM_REFUSED = 'This gift has already been redeemed.';
