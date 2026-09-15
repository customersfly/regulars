import { and, count, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer } from './db/schema';
import { DEMO_BASELINE, demoHistory, type Restaurant } from './demo';
import { localToday } from './dashboard-history';
import { findWelcomeCampaign } from './offers';
import { HISTORY_DAYS, addDays, parseDay } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import { parseRedemption } from '$lib/redemption';

/**
 * The demo restaurant's dashboard figures: the generated baseline, with the
 * live demo activity layered on top.
 *
 * One function for both surfaces that draw them — `/demo/dashboard` and the
 * demo restaurant's own `/dashboard/trattoria-sole`. The second used to run
 * `ownerStats` like any restaurant, and since the purge keeps only a week of
 * rows and the baseline lives only in code, an admin opening Owner view on the
 * demo met a row of zeros under a "Live" chip — the one screen the walkthrough
 * calls "what a real owner opens", answering differently at two URLs.
 *
 * Call `purgeDemoData` first where the page is public; the counts assume
 * everything left is at most a week old.
 */
export async function demoDashboardStats(rest: Restaurant): Promise<DashboardStats> {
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
      clicked: count(offer.clickedAt),
      redeemed: count(offer.redeemedAt),
      used: sql<number>`count(*) filter (where ${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)`
    })
    .from(offer)
    .where(
      welcome
        ? and(eq(offer.restaurantId, rest.id), eq(offer.campaignId, welcome.campaignId))
        : eq(offer.restaurantId, rest.id)
    );

  const liveSignups = Number(cust.signups);
  const liveIssued = Number(off.issued);
  const liveClicked = Number(off.clicked);
  const liveRedeemed = Number(off.redeemed);
  const liveUsed = Number(off.used);

  const b = DEMO_BASELINE;
  const signups = b.totalSignups + liveSignups;
  const issued = b.totalSignups + liveIssued;
  const clicked = b.offersClicked + liveClicked;
  const redeemed = b.offersRedeemed + liveRedeemed;
  const used = b.offersUsed + liveUsed;

  const today = localToday(rest.timezone);

  /**
   * The generated history, with the visitor's own signup and link click added to
   * today's bucket.
   *
   * That layering is the point of the demo dashboard (functional spec §8): the
   * visitor has just been through the guest flow, and seeing their own visit move
   * the chart is what makes the numbers read as live rather than as a mockup.
   */
  const history = demoHistory(today);
  const bumpToday = (series: { day: string; value: number }[], amount: number) =>
    amount === 0
      ? series
      : series.map((point) =>
          point.day === today ? { ...point, value: point.value + amount } : point
        );

  return {
    today,
    timezone: rest.timezone,
    // The demo restaurant is provisioned with both doors (`DEMO_RESTAURANT`),
    // so a prospect sees the fuller dashboard. Read from the row rather than
    // written here again, so the two cannot disagree.
    redemption: parseRedemption(rest.redemption) ?? 'both',
    signups,
    signupsThisWeek: b.signupsThisWeek + liveSignups,
    issued,
    clicked,
    redeemed,
    used,
    // The baseline guarantees a non-zero denominator, but the rule is the same
    // one every dashboard follows: no offers, no rate.
    clickRate: issued > 0 ? clicked / issued : null,
    useRate: issued > 0 ? used / issued : null,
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
      clicks: bumpToday(history.clicks, liveClicked),
      redemptions: bumpToday(history.redemptions, liveRedeemed)
    },
    // The demo restaurant has no partner codes, so the dashboard draws no
    // source table — the same answer a real restaurant without one gets.
    sources: []
  };
}
