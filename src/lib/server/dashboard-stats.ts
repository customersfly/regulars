import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { effectiveAvgCheck } from './avg-check';
import { dashboardHistory, localToday } from './dashboard-history';
import { findWelcomeCampaign } from './offers';
import type { DashboardStats } from '$lib/dashboard/stats';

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
  avgCheckCents: number;
  googlePlaceId: string | null;
}

export async function ownerStats(rest: StatsRestaurant): Promise<DashboardStats> {
  // Only the campaign-scoped queries wait on this; the rest start now. Awaiting
  // it up front would have put a whole round trip in front of queries that never
  // look at the result.
  const welcomeCampaign = findWelcomeCampaign(rest.id);
  // Resolves without a query unless the restaurant has no average check set, and
  // runs alongside `welcomeCampaign` when it does — the history already waits on
  // one depth-1 query, so waiting on two costs it nothing.
  const avgCheck = effectiveAvgCheck(rest);

  const [[signups], [offers], [firstReading], [latestReading], history, avg] = await Promise.all([
    // Both signup figures in one pass; customer_restaurant_created_idx serves
    // the filter.
    db
      .select({
        total: count(),
        thisWeek: sql<number>`count(*) filter (where ${customer.createdAt} >= now() - interval '7 days')`
      })
      .from(customer)
      .where(eq(customer.restaurantId, rest.id)),

    // Scoped to the welcome campaign, like the demo dashboard, so these stay a
    // welcome-funnel story once broadcasts can issue offers too.
    welcomeCampaign.then((welcome) =>
      db
        .select({
          issued: count(),
          redeemed: count(offer.redeemedAt),
          recordedCents: sql<number>`coalesce(sum(${offer.checkAmountCents}), 0)`,
          redeemedNoCheck: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null and ${offer.checkAmountCents} is null)`
        })
        .from(offer)
        .where(
          welcome
            ? and(eq(offer.restaurantId, rest.id), eq(offer.campaignId, welcome.campaignId))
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
    // same welcome campaign as the aggregate above — a chart that counted
    // redemptions the total over it excluded would read as a bug in one of them.
    // Valued at the same average for the same reason: the tile is the sum of
    // these bars, so a chart estimating at a different rate would not add up to
    // the number above it.
    Promise.all([welcomeCampaign, avgCheck]).then(([welcome, effective]) =>
      dashboardHistory({
        restaurantId: rest.id,
        timezone: rest.timezone,
        avgCheckCents: effective.cents,
        campaignId: welcome?.campaignId
      })
    ),

    avgCheck
  ]);

  const issued = Number(offers.issued);
  const redeemed = Number(offers.redeemed);
  const recordedCents = Number(offers.recordedCents);

  return {
    // The restaurant's day, not the server's and not the viewer's — every bucket
    // boundary on the page is measured from it.
    today: localToday(rest.timezone),
    timezone: rest.timezone,
    signups: Number(signups.total),
    signupsThisWeek: Number(signups.thisWeek),
    issued,
    redeemed,
    // Null rather than 0/0. A restaurant that has issued nothing has no rate,
    // and NaN renders as "NaN%".
    redemptionRate: issued > 0 ? redeemed / issued : null,
    recordedCents,
    // Functional spec §6: recorded + (redemptions without a check × average
    // check). The average is `avg.cents`, not the restaurant's column — see
    // `effectiveAvgCheck` for what stands in when that column is unset.
    estimatedCents: recordedCents + Number(offers.redeemedNoCheck) * avg.cents,
    avgCheck: avg,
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
