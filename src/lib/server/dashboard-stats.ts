import { asc, count, desc, eq, sql, and } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { dashboardHistory, localToday } from './dashboard-history';
import { automationRow } from './automations';
import { signupSources } from './partners';
import type { DashboardStats } from '$lib/dashboard/stats';
import { modeOf } from '$lib/redemption';
import { countUsed } from './use-rule';
import { withDemoBaseline } from './demo-stats';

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
  isDemo: boolean;
}

/**
 * The figures a restaurant's dashboard shows: counted, or for the demo,
 * counted with its generated baseline laid over (`withDemoBaseline`).
 */
export async function dashboardStats(rest: StatsRestaurant): Promise<DashboardStats> {
  const counted = await ownerStats(rest);
  return rest.isDemo ? withDemoBaseline(counted) : counted;
}

/** The figures as counted, for any restaurant. */
export async function ownerStats(rest: Omit<StatsRestaurant, 'isDemo'>): Promise<DashboardStats> {
  const mode = modeOf(rest.redemption);
  // Not awaited up front: only the campaign-scoped queries wait on it. The row,
  // not the issuing set: a welcome with every offer retired still has a funnel.
  const welcomeCampaign = automationRow(rest.id, 'welcome');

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
      // `used` counts each offer once, through the doors the restaurant has.
      welcomeCampaign.then((welcome) =>
        db
          .select({
            issued: count(),
            clicked: count(offer.clickedAt),
            redeemed: count(offer.redeemedAt),
            used: countUsed(mode)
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
          welcomeCampaignId: welcome?.campaignId,
          redemption: mode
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
    redemption: mode,
    signups: Number(signups.total),
    signupsThisWeek: Number(signups.thisWeek),
    issued,
    clicked,
    redeemed,
    used,
    // Null rather than 0/0: NaN renders as "NaN%".
    rate: issued > 0 ? used / issued : null,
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
