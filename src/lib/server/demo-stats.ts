import { and, count, eq } from 'drizzle-orm';
import { db } from './db';
import { customer, offer } from './db/schema';
import { DEMO_BASELINE, demoHistory, type Restaurant } from './demo';
import { localToday } from './dashboard-history';
import { automationRow } from './automations';
import { HISTORY_DAYS, addDays, parseDay } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import { modeOf } from '$lib/redemption';
import { countUsed } from './use-rule';

/**
 * The demo restaurant's dashboard figures: the generated baseline with live
 * demo activity layered on top. Serves both `/demo/dashboard` and the demo
 * restaurant's own `/dashboard/{slug}`. Call `purgeDemoData` first where the
 * page is public; the counts assume everything left is at most a week old.
 */
export async function demoDashboardStats(rest: Restaurant): Promise<DashboardStats> {
  const [cust] = await db
    .select({ signups: count() })
    .from(customer)
    .where(eq(customer.restaurantId, rest.id));
  const mode = modeOf(rest.redemption);
  // Scoped to the welcome campaign, as the owner dashboard's figures are.
  const welcome = await automationRow(rest.id, 'welcome');
  const [off] = await db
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

  // The generated history, with the visitor's own activity added to today's bucket.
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
    redemption: mode,
    signups,
    signupsThisWeek: b.signupsThisWeek + liveSignups,
    issued,
    clicked,
    redeemed,
    used,
    rate: issued > 0 ? used / issued : null,
    // Fictional, so no place ID; the review figures come from the baseline.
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
    // No partner codes, so no source table.
    sources: []
  };
}
