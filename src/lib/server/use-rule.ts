import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import type { Redemption } from '#lib/redemption.js';
import { customer, offer, restaurant } from '#lib/server/db/schema.js';

/**
 * When a gift counts as used, in SQL: through a door the restaurant has. A click for online, an
 * in-store redemption for in store, either for both; a call writes `clicked_at`, so it is a
 * click. Every count of "used" (dashboard tiles, campaign pages, partner sources, referral
 * rewards) goes through here. `isUsed` in `#lib/redemption` is the same rule for one row.
 */

export { isUsed, USE_WORDING, type Redemption, type UseWording } from '#lib/redemption.js';

/**
 * The offer in scope counts as used at a restaurant whose doors are `mode`. `'both'` also means
 * "the guest engaged at all", which the review request and the invite follow; it matches
 * `offer_engaged_idx`'s predicate.
 */
export function usedWhere(mode: Redemption): SQL {
  switch (mode) {
    case 'online':
      return isNotNull(offer.clickedAt);
    case 'in-store':
      return isNotNull(offer.redeemedAt);
    case 'both':
      return sql`(${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)`;
  }
}

/** When the guest first used the offer through either door; `offer_engaged_idx`'s expression. */
export function firstUsedAt(): SQL<Date | null> {
  return sql<Date | null>`least(${offer.clickedAt}, ${offer.redeemedAt})`;
}

/**
 * When the offer first counted as used, by each row's own restaurant: for a query spanning
 * restaurants, where no one mode applies. Needs `restaurant` joined. It earns a referral reward.
 */
export function qualifiedAt(): SQL<Date | null> {
  return sql<Date | null>`case ${restaurant.redemption}
    when 'online' then ${offer.clickedAt}
    when 'in-store' then ${offer.redeemedAt}
    else least(${offer.clickedAt}, ${offer.redeemedAt}) end`;
}

/** How many offers in scope count as used. Counts `offer.id`, so a LEFT JOIN miss counts nothing. */
export function countUsed(mode: Redemption): SQL<number> {
  return sql<number>`(count(${offer.id}) filter (where ${usedWhere(mode)}))::int`;
}

/** Each guest's welcome offer, as a LEFT JOIN condition from `customer`. */
export function welcomeOfferJoin(welcomeCampaignId: string): SQL {
  return and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaignId))!;
}

/** The share of issued gifts used. Null before anything is issued, so a page says so. */
export function useRate({ used, issued }: { used: number; issued: number }): number | null {
  return issued > 0 ? used / issued : null;
}
