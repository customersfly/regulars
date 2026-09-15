import { asc, count, desc, eq, sql, and } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { dashboardHistory, localToday } from './dashboard-history';
import { findWelcomeCampaign } from './offers';
import { signupSources } from './partners';
import type { DashboardStats } from '$lib/dashboard/stats';
import { parseRedemption } from '$lib/redemption';

/**
 * Everything the results dashboard reports, for one restaurant. Lives here
 * rather than in the route's `load` so the positional `Promise.all` below can
 * be tested without a request.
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
  // Not awaited up front: only the campaign-scoped queries wait on it.
  const welcomeCampaign = findWelcomeCampaign(rest.id);

  const [[signups], [offers], [firstReading], [latestReading], history, sources] =
    await Promise.all([
      db
        .select({
          total: count(),
          thisWeek: sql<number>`count(*) filter (where ${customer.createdAt} >= now() - interval '7 days')`
        })
        .from(customer)
        .where(eq(customer.restaurantId, rest.id)),

      // Scoped to the welcome campaign so these stay a welcome-funnel story;
      // `used` counts each offer once whichever door the guest went through.
      welcomeCampaign.then((welcome) =>
        db
          .select({
            issued: count(),
            clicked: count(offer.clickedAt),
            redeemed: count(offer.redeemedAt),
            used: sql<number>`count(*) filter (where ${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)`
          })
          .from(offer)
          .where(
            welcome
              ? and(eq(offer.restaurantId, rest.id), eq(offer.campaignId, welcome.campaignId))
              : eq(offer.restaurantId, rest.id)
          )
      ),

      // Readings are append-only: the oldest is the baseline, the newest the current count.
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

      // The same welcome campaign as the aggregate above, or the chart and the
      // total over it would disagree.
      welcomeCampaign.then((welcome) =>
        dashboardHistory({
          restaurantId: rest.id,
          timezone: rest.timezone,
          campaignId: welcome?.campaignId
        })
      ),

      welcomeCampaign.then((welcome) =>
        signupSources({
          restaurantId: rest.id,
          timezone: rest.timezone,
          welcomeCampaignId: welcome?.campaignId
        })
      )
    ]);

  const issued = Number(offers.issued);
  const clicked = Number(offers.clicked);
  const redeemed = Number(offers.redeemed);
  const used = Number(offers.used);

  return {
    // The restaurant's day, not the server's or the viewer's.
    today: localToday(rest.timezone),
    timezone: rest.timezone,
    redemption: parseRedemption(rest.redemption) ?? 'online',
    signups: Number(signups.total),
    signupsThisWeek: Number(signups.thisWeek),
    issued,
    clicked,
    redeemed,
    used,
    // Null rather than 0/0: NaN renders as "NaN%".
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
    history,
    sources
  };
}
