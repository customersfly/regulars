import { and, count, eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import {
  DEMO_BASELINE,
  DEMO_OFFER_COOKIE,
  demoHistory,
  ensureDemoRestaurant,
  purgeDemoData
} from '$lib/server/demo';
import { localToday } from '$lib/server/dashboard-history';
import { findWelcomeCampaign } from '$lib/server/offers';
import { HISTORY_DAYS, addDays, parseDay } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await purgeDemoData();
  const rest = await ensureDemoRestaurant();

  // Live demo activity (everything is ≤7 days old thanks to the purge),
  // layered on top of the seeded baseline constants
  const [cust] = await db
    .select({ signups: count() })
    .from(customer)
    .where(eq(customer.restaurantId, rest.id));
  // Scoped to the welcome campaign so these stay a welcome-funnel story once
  // broadcasts can issue offers too.
  const welcome = await findWelcomeCampaign(rest.id);
  const [off] = await db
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
    );

  const liveSignups = Number(cust.signups);
  const liveIssued = Number(off.issued);
  const liveRedeemed = Number(off.redeemed);
  const liveRecordedCents = Number(off.recordedCents);
  const liveRedeemedNoCheck = Number(off.redeemedNoCheck);

  const b = DEMO_BASELINE;
  const signups = b.totalSignups + liveSignups;
  const offersIssued = b.totalSignups + liveIssued;
  const redeemed = b.offersRedeemed + liveRedeemed;
  const recordedCents = b.recordedRevenueCents + liveRecordedCents;
  const redeemedNoCheck = b.offersRedeemed - b.checksRecorded + liveRedeemedNoCheck;

  const today = localToday(rest.timezone);

  /**
   * The generated history, with the visitor's own signup and redemption added to
   * today's bucket.
   *
   * That layering is the point of the demo dashboard (functional spec §8): the
   * visitor has just been through the guest flow, and seeing their own visit move
   * the chart is what makes the numbers read as live rather than as a mockup.
   */
  const history = demoHistory(today, rest.avgCheckCents);
  const bumpToday = (series: { day: string; value: number }[], amount: number) =>
    amount === 0
      ? series
      : series.map((point) => (point.day === today ? { ...point, value: point.value + amount } : point));

  const stats: DashboardStats = {
    today,
    timezone: rest.timezone,
    signups,
    signupsThisWeek: b.signupsThisWeek + liveSignups,
    issued: offersIssued,
    redeemed,
    redemptionRate: redeemed / offersIssued,
    recordedCents,
    // Spec §6: recorded + (redemptions without a check × average check)
    estimatedCents: recordedCents + redeemedNoCheck * rest.avgCheckCents,
    // Always `configured` — `DEMO_BASELINE` sets the demo restaurant's average
    // check, so it never reaches the fallback in `effectiveAvgCheck`, and the
    // generated history above is built at this same figure.
    avgCheck: { cents: rest.avgCheckCents, source: 'configured', sampleSize: 0 },
    // The demo restaurant is fictional, so there is no Google listing behind it
    // and no place ID to refresh from. Its review figures come from the baseline
    // instead — which is why the review card gates on having readings rather than
    // on `hasPlaceId`.
    hasPlaceId: false,
    reviews: {
      start: b.googleReviewsStart,
      current: b.googleReviewsCurrent,
      rating: 4.6,
      // The first day `demoHistory` generates, which is `HISTORY_DAYS` back.
      since: parseDay(addDays(today, -HISTORY_DAYS)).toISOString(),
      updatedAt: new Date().toISOString()
    },
    history: {
      ...history,
      signups: bumpToday(history.signups, liveSignups),
      redemptions: bumpToday(history.redemptions, liveRedeemed),
      recordedCents: bumpToday(history.recordedCents, liveRecordedCents),
      estimatedCents: bumpToday(
        history.estimatedCents,
        liveRecordedCents + liveRedeemedNoCheck * rest.avgCheckCents
      )
    }
  };

  // Visitor's own activity, for the "That's you" rows
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let visitor = null;
  if (token) {
    const [row] = await db
      .select({ offer, customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    if (row) {
      visitor = {
        firstName: row.customer.firstName,
        redeemedAt: row.offer.redeemedAt,
        checkAmountCents: row.offer.checkAmountCents
      };
    }
  }

  return {
    restaurantName: rest.name,
    stats,
    visitor
  };
};
