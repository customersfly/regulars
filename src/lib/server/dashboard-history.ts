import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  sql,
  type AnyColumn
} from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { HISTORY_DAYS, type DayPoint } from '$lib/dashboard/series';
import type { DashboardHistory } from '$lib/dashboard/stats';
import { dateTimeLocalInZone } from '$lib/wall-clock';

/**
 * The daily history behind the dashboard's charts and deltas.
 *
 * One point per local day per measure, which is the coarsest shape the charts
 * can be built from and the finest the owner ever asked about. The grouping into
 * weeks, and the comparison against the previous window, happen in
 * `$lib/dashboard/series` — on data already in the browser, so changing the range
 * costs nothing.
 *
 * ## "A day" means a day where the restaurant is
 *
 * Every timestamp is a `timestamptz`, so a link clicked at 11pm on Friday
 * in New York is stored as Saturday 04:00 UTC. Grouped by UTC date it would land
 * on the owner's Saturday, and Friday night — the busiest shift of the
 * week — would be split down the middle. So the day is derived through
 * `at time zone <restaurant.timezone>`, and the caller's `today` must come from
 * the same zone.
 */

/** A margin over the two windows `series` compares, so neither end is clipped. */
const FETCH_DAYS = HISTORY_DAYS + 2;

export interface HistoryScope {
  restaurantId: string;
  /** IANA zone from `restaurant.timezone`. */
  timezone: string;
  /**
   * The campaigns that issue an offer at signup — the welcome campaign and
   * every partner sign (`signupCampaignIds`). Present so the charts are scoped
   * exactly as the headline figures are: a chart that counted broadcast clicks
   * the total above it excluded would read as a bug in one of them.
   *
   * A list rather than one id since partner signs arrived. Scoped to the
   * welcome campaign alone, every guest who joined from a sign in a partner's
   * window would have vanished from the restaurant's own engagement charts —
   * the clicks are still the restaurant's, whichever door produced them (§52).
   */
  campaignIds?: string[];
}

/** Today in the restaurant's zone, as the `'YYYY-MM-DD'` the series work in. */
export function localToday(timezone: string, now = new Date()): string {
  return dateTimeLocalInZone(now, timezone).slice(0, 10);
}

/** The window every query below is bounded by. */
const window = () => sql`now() - make_interval(days => ${FETCH_DAYS})`;

/**
 * `<column> at time zone <tz>`, rendered as the day it fell on locally.
 *
 * Exported so anything else grouping by local day — `campaign-stats.ts` and
 * `setup-state.ts` are the others — buckets by the same expression. Two of
 * these would be two answers to "which day was that click on?", and they would
 * differ for exactly the late-evening rows the doc comment above is about.
 *
 * The zone may be a **column** as well as a literal. One restaurant's history
 * knows its own timezone before the query runs; the admin list summarises every
 * restaurant at once, each in its own zone, and joins `restaurant.timezone` in
 * to say so. Postgres takes either on the right of `at time zone`, and both
 * render through this one expression rather than growing a second.
 */
export const localDay = (column: AnyColumn, timezone: AnyColumn | string) =>
  sql<string>`to_char(${column} at time zone ${timezone}, 'YYYY-MM-DD')`;

/**
 * `group by`/`order by` the first selected column, by position.
 *
 * Not by repeating the `localDay` expression, which is the obvious way and does
 * not work: Drizzle renders a column unqualified in the select list but
 * table-qualified inside `group by`, so Postgres sees two different expressions
 * and rejects the query with "column must appear in the GROUP BY clause". The
 * ordinal names the select item itself, so there is nothing to mismatch.
 *
 * Exported with `localDay`, which it exists to serve.
 */
export const BY_DAY = sql`1`;

export async function dashboardHistory(scope: HistoryScope): Promise<DashboardHistory> {
  const { restaurantId, timezone, campaignIds } = scope;

  const signupDay = localDay(customer.createdAt, timezone);
  const clickDay = localDay(offer.clickedAt, timezone);
  const redemptionDay = localDay(offer.redeemedAt, timezone);
  const readingDay = localDay(reviewCountEntry.createdAt, timezone);

  const [signups, clicks, redemptions, readings, [baseline]] = await Promise.all([
    db
      .select({ day: signupDay, value: sql<number>`count(*)::int` })
      .from(customer)
      .where(and(eq(customer.restaurantId, restaurantId), gte(customer.createdAt, window())))
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),

    // First clicks only — `clicked_at` records the first tap on the tracked
    // link, and later ones only redirect, so this counts guests who engaged
    // rather than page loads.
    db
      .select({ day: clickDay, value: sql<number>`count(*)::int` })
      .from(offer)
      .where(
        and(
          eq(offer.restaurantId, restaurantId),
          isNotNull(offer.clickedAt),
          gte(offer.clickedAt, window()),
          ...(campaignIds ? [inArray(offer.campaignId, campaignIds)] : [])
        )
      )
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),

    // In-store redemptions, the other engagement signal, bucketed exactly as
    // the clicks are. Fetched for every restaurant, online-only ones included,
    // where it is a cheap empty scan: one shape for the contract, and the
    // page decides from `redemption` whether to draw it.
    db
      .select({ day: redemptionDay, value: sql<number>`count(*)::int` })
      .from(offer)
      .where(
        and(
          eq(offer.restaurantId, restaurantId),
          isNotNull(offer.redeemedAt),
          gte(offer.redeemedAt, window()),
          ...(campaignIds ? [inArray(offer.campaignId, campaignIds)] : [])
        )
      )
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),

    // Ordered oldest-first and reduced to one reading per day below, rather than
    // taken as `max(count)` per day: a Google total can genuinely fall when a
    // review is deleted, and a max would quietly refuse to show the drop.
    db
      .select({ day: readingDay, value: reviewCountEntry.count })
      .from(reviewCountEntry)
      .where(
        and(
          eq(reviewCountEntry.restaurantId, restaurantId),
          gte(reviewCountEntry.createdAt, window())
        )
      )
      .orderBy(asc(reviewCountEntry.createdAt)),

    db
      .select({ value: reviewCountEntry.count })
      .from(reviewCountEntry)
      .where(
        and(
          eq(reviewCountEntry.restaurantId, restaurantId),
          lt(reviewCountEntry.createdAt, window())
        )
      )
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(1)
  ]);

  return {
    signups,
    clicks,
    redemptions,
    reviews: lastPerDay(readings),
    reviewBaseline: baseline ? baseline.value : null
  };
}

/**
 * Collapses same-day readings to the last one taken, keeping day order.
 *
 * Done here rather than left to the consumer so the returned series holds one
 * point per day, like every other series in this object.
 */
function lastPerDay(readings: readonly DayPoint[]): DayPoint[] {
  const byDay = new Map<string, number>();
  for (const reading of readings) byDay.set(reading.day, reading.value);
  return [...byDay].map(([day, value]) => ({ day, value }));
}
