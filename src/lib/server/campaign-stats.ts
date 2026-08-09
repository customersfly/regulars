import { and, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import { BY_DAY, localDay } from './dashboard-history';
import type { DayPoint } from '$lib/dashboard/series';

/**
 * How one campaign is doing, for the panel under its own messages.
 *
 * Deliberately narrower than `dashboard-history.ts`, which answers "how is the
 * restaurant doing" across every measure and half a year. This answers one
 * question about one campaign — did the offers it issued get used — and the
 * window is only as long as the chart beside it draws.
 *
 * The bucketing helpers come from `dashboard-history.ts` rather than being
 * written again here. A second `to_char(… at time zone …)` would be a second
 * answer to "which day was that redemption on?", and the two would disagree for
 * exactly the late-evening rows that module's header comment is about.
 */

/** Days fetched for the series: the chart's 30, plus margin at the edges. */
const WINDOW_DAYS = 35;

export interface AutomationTotals {
  /** Offers this campaign has issued, all time. */
  issued: number;
  /** How many of them were redeemed. */
  redeemed: number;
  /**
   * `redeemed / issued`, or null when nothing has been issued — there is no
   * rate against nothing, and 0% would read as "this is not working" rather
   * than "this has not run yet".
   */
  rate: number | null;
  /** Takings actually rung up against this campaign's redemptions. */
  recordedCents: number;
  /**
   * The same, plus every redemption with no check priced at the restaurant's
   * average. This is the headline figure, matching the dashboard's "Revenue
   * from returning VIPs" tile — most redemptions never get an amount typed in,
   * so recorded alone understates a working campaign badly enough to read as a
   * failing one.
   */
  estimatedCents: number;
}

export interface AutomationStats extends AutomationTotals {
  /** One point per local day, for the chart. Days with none are absent. */
  redemptions: DayPoint[];
}

export interface StatsScope {
  campaignId: string;
  /** IANA zone from `restaurant.timezone`. */
  timezone: string;
  /**
   * What to price a redemption with no check at; 0 makes estimated equal
   * recorded. Callers pass `effectiveAvgCheck(rest).cents` rather than the
   * restaurant's column — for a restaurant with no configured average those are
   * different numbers, and the dashboard's tile uses the former.
   */
  avgCheckCents: number;
}

/**
 * Counts and revenue for one campaign's offers, in one query.
 *
 * Scoped by `offer.campaignId`, which is what makes these the *campaign's*
 * numbers rather than the restaurant's — the welcome offer and a broadcast drop
 * both mint offers against the same restaurant, and an owner reading "43%" on
 * the birthday page must be reading birthdays.
 *
 * The revenue arithmetic is deliberately the same as `ownerStats`': sum the
 * recorded checks, then price the redemptions without one at the average. Two
 * ways of answering "what did this earn?" would put two different totals on two
 * pages of the same dashboard.
 *
 * Split from `automationStats` because the campaigns *list* wants only these
 * figures. Fetching the daily series alongside them cost a second HTTP round
 * trip per automation — neon-http sends one per statement — for data the list
 * then dropped on the floor.
 */
export async function automationTotals(scope: StatsScope): Promise<AutomationTotals> {
  const { campaignId, avgCheckCents } = scope;

  const [totals] = await db
    .select({
      issued: sql<number>`count(*)::int`,
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)::int`,
      recordedCents: sql<number>`coalesce(sum(${offer.checkAmountCents}), 0)::int`,
      // Redeemed but never rung up — the ones priced at the average below.
      noCheck: sql<number>`count(*) filter (
        where ${offer.redeemedAt} is not null and ${offer.checkAmountCents} is null
      )::int`
    })
    .from(offer)
    .where(eq(offer.campaignId, campaignId));

  const issued = totals?.issued ?? 0;
  const redeemed = totals?.redeemed ?? 0;
  const recordedCents = totals?.recordedCents ?? 0;
  return {
    issued,
    redeemed,
    rate: issued > 0 ? redeemed / issued : null,
    recordedCents,
    estimatedCents: recordedCents + (totals?.noCheck ?? 0) * avgCheckCents
  };
}

/** The totals, plus the daily series the automation's own page charts. */
export async function automationStats(scope: StatsScope): Promise<AutomationStats> {
  const { campaignId, timezone } = scope;
  const redeemDay = localDay(offer.redeemedAt, timezone);
  const window = sql`now() - make_interval(days => ${WINDOW_DAYS})`;

  const [totals, redemptions] = await Promise.all([
    automationTotals(scope),
    db
      .select({ day: redeemDay, value: sql<number>`count(*)::int` })
      .from(offer)
      .where(
        and(
          eq(offer.campaignId, campaignId),
          isNotNull(offer.redeemedAt),
          gte(offer.redeemedAt, window)
        )
      )
      .groupBy(BY_DAY)
      .orderBy(BY_DAY)
  ]);

  return { ...totals, redemptions };
}
