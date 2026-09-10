import { asc, count, desc, eq, inArray, sql, and } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { dashboardHistory, localToday } from './dashboard-history';
import { signupCampaignIds } from './offers';
import type { DashboardStats } from '$lib/dashboard/stats';
import { parseRedemption } from '$lib/redemption';

/**
 * Everything the results dashboard reports, for one restaurant.
 *
 * Lives here rather than in the route's `load` so it can be tested without a
 * request: the assembly below destructures one `Promise.all` positionally, and a
 * mismatch between that array and its destructuring is a runtime crash on the
 * page an owner opens first. The route keeps only what is genuinely a route's
 * job — checking the membership named in the URL.
 *
 * Deliberately no count of the entries here. There was one, it said seven when
 * there were five, and a tally that has drifted is worse than none: it invites
 * the next reader to check their new query against a number that was never
 * right. Count the array.
 */

/** The columns of `restaurant` the figures are derived from or scoped by. */
export interface StatsRestaurant {
  id: string;
  timezone: string;
  googlePlaceId: string | null;
  /** The column's string; an unknown value reads as online, the strict case. */
  redemption: string;
}

export async function ownerStats(rest: StatsRestaurant): Promise<DashboardStats> {
  // Only the campaign-scoped queries wait on this; the rest start now. Awaiting
  // it up front would have put a whole round trip in front of queries that never
  // look at the result.
  const signupCampaigns = signupCampaignIds(rest.id);

  const [[signups], [offers], [firstReading], [latestReading], history] = await Promise.all([
    // Both signup figures in one pass; customer_restaurant_created_idx serves
    // the filter.
    db
      .select({
        total: count(),
        thisWeek: sql<number>`count(*) filter (where ${customer.createdAt} >= now() - interval '7 days')`
      })
      .from(customer)
      .where(eq(customer.restaurantId, rest.id)),

    // Scoped to the campaigns that issue an offer at signup — the welcome
    // campaign and every partner sign — so these stay a signup-funnel story
    // rather than counting a broadcast's clicks, and so a guest who joined
    // from a sign in a partner's window still counts as this restaurant's
    // (§52). `clicked_at` is first-click-wins, so this counts guests who used
    // their link, not taps; `redeemed_at` is written once, so likewise. `used`
    // counts each offer once whichever door — or both — the guest went through.
    signupCampaigns.then((ids) =>
      db
        .select({
          issued: count(),
          clicked: count(offer.clickedAt),
          redeemed: count(offer.redeemedAt),
          used: sql<number>`count(*) filter (where ${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)`
        })
        .from(offer)
        .where(
          // An empty list means the restaurant has no welcome campaign, which
          // is broken data rather than a state to model — the restaurant's
          // own offers are the honest fallback, exactly as before.
          ids.length > 0
            ? and(eq(offer.restaurantId, rest.id), inArray(offer.campaignId, ids))
            : eq(offer.restaurantId, rest.id)
        )
    ),

    // Readings are append-only, so the oldest is the baseline and the newest is
    // where the restaurant stands now.
    db
      .select({ count: reviewCountEntry.count, createdAt: reviewCountEntry.createdAt })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, rest.id))
      .orderBy(asc(reviewCountEntry.createdAt))
      .limit(1),
    db
      .select({
        count: reviewCountEntry.count,
        rating: reviewCountEntry.rating,
        createdAt: reviewCountEntry.createdAt
      })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, rest.id))
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(1),

    // The daily series behind the charts and the period deltas, scoped to the
    // same campaigns as the aggregate above — a chart that counted clicks the
    // total over it excluded would read as a bug in one of them.
    signupCampaigns.then((ids) =>
      dashboardHistory({
        restaurantId: rest.id,
        timezone: rest.timezone,
        campaignIds: ids.length > 0 ? ids : undefined
      })
    )
  ]);

  const issued = Number(offers.issued);
  const clicked = Number(offers.clicked);
  const redeemed = Number(offers.redeemed);
  const used = Number(offers.used);

  return {
    // The restaurant's day, not the server's and not the viewer's — every bucket
    // boundary on the page is measured from it.
    today: localToday(rest.timezone),
    timezone: rest.timezone,
    redemption: parseRedemption(rest.redemption) ?? 'online',
    signups: Number(signups.total),
    signupsThisWeek: Number(signups.thisWeek),
    issued,
    clicked,
    redeemed,
    used,
    // Null rather than 0/0. A restaurant that has issued nothing has no rate,
    // and NaN renders as "NaN%".
    clickRate: issued > 0 ? clicked / issued : null,
    useRate: issued > 0 ? used / issued : null,
    hasPlaceId: Boolean(rest.googlePlaceId),
    reviews: latestReading
      ? {
          start: firstReading?.count ?? latestReading.count,
          current: latestReading.count,
          rating: latestReading.rating,
          since: (firstReading?.createdAt ?? latestReading.createdAt).toISOString(),
          updatedAt: latestReading.createdAt.toISOString()
        }
      : null,
    history
  };
}
