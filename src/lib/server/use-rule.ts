import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { customer, offer, restaurant } from './db/schema';
import type { Redemption } from '#lib/redemption.js';

/**
 * When a gift counts as used, in SQL: through a door the restaurant has. A
 * click for online, an in-store redemption for in store, either for both. The
 * dashboard's tiles, the campaign pages, the partner sources and the referral
 * reward all count by this rule, so none of them can disagree. The wording that
 * goes with it is `USE_WORDING` in `#lib/redemption`. See docs/decisions.md,
 * "A referral reward follows the restaurant's doors".
 */

/**
 * Whether an offer counts as used at a restaurant whose doors are `mode`, as a
 * `where` fragment over `offer`. `'both'` is also "the guest has engaged at
 * all", which the review request and the invite follow; it matches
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

/**
 * When the guest first used the offer through either door: `least()` skips
 * nulls, and is fixed once either stamp is set. The expression `offer_engaged_idx` is built on.
 */
export const firstUsedAt = sql<Date | null>`least(${offer.clickedAt}, ${offer.redeemedAt})`;

/**
 * The call door's tap was the offer's first click: the door writes both
 * stamps in one statement, so they are equal. The one rule that tells a click
 * row from a call wherever both are shown; a call after an online click keeps
 * its own, later stamp.
 */
export const callWasFirstClick = sql<boolean>`(${offer.calledAt} is not null and ${offer.calledAt} = ${offer.clickedAt})`;

/**
 * How many offers count as used, as an aggregate. Counts `offer.id`, so a LEFT
 * JOIN that found no offer counts nothing.
 */
export function countUsed(mode: Redemption) {
  return sql<number>`count(${offer.id}) filter (where ${usedWhere(mode)})::int`;
}

/**
 * Each guest's welcome offer, as the condition of a LEFT JOIN from `customer`,
 * for the "used" half of a count. `offer_customer_active_uq` gives a guest at
 * most one, so the join cannot fan out; with no welcome campaign it finds none.
 */
export function welcomeOfferJoin(welcomeCampaignId: string | undefined) {
  return welcomeCampaignId
    ? and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaignId))
    : sql`false`;
}

/**
 * When the offer first counted as used, by each row's own restaurant: for a
 * query spanning restaurants, where no one mode applies. Needs `restaurant`
 * joined. It is what earns a referrer their reward.
 */
export function qualifiedAt() {
  return sql<Date | null>`case ${restaurant.redemption}
    when 'online' then ${offer.clickedAt}
    when 'in-store' then ${offer.redeemedAt}
    else ${firstUsedAt} end`;
}

/**
 * The share of issued gifts used, the one rate every page reports. Null before
 * anything is issued, so a page says so rather than "0%" (or "NaN%").
 */
export function useRate({ used, issued }: { used: number; issued: number }): number | null {
  return issued > 0 ? used / issued : null;
}
