import { and, eq, isNotNull, or, sql } from 'drizzle-orm';
import { customer, offer, restaurant } from './db/schema';
import type { Redemption } from '$lib/redemption';

/**
 * When a gift counts as used, in SQL: through a door the restaurant has. A
 * click for online, an in-store redemption for in store, either for both. The
 * dashboard's tiles, the campaign pages, the partner sources and the referral
 * reward all count by this rule, so none of them can disagree. The wording that
 * goes with it is `USE_WORDING` in `$lib/redemption`. See docs/decisions.md,
 * "A referral reward follows the restaurant's doors".
 */

/** Whether an offer counts as used at a restaurant whose doors are `mode`, as a `where` fragment over `offer`. */
function usedWhere(mode: Redemption) {
  switch (mode) {
    case 'online':
      return isNotNull(offer.clickedAt);
    case 'in-store':
      return isNotNull(offer.redeemedAt);
    case 'both':
      return or(isNotNull(offer.clickedAt), isNotNull(offer.redeemedAt))!;
  }
}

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
    else least(${offer.clickedAt}, ${offer.redeemedAt}) end`;
}

/**
 * The share of issued gifts used, the one rate every page reports. Null before
 * anything is issued, so a page says so rather than "0%" (or "NaN%").
 */
export function useRate({ used, issued }: { used: number; issued: number }): number | null {
  return issued > 0 ? used / issued : null;
}
