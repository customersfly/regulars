import { and, asc, desc, eq, gte, isNotNull, lt, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, reviewCountEntry } from './db/schema';
import { HISTORY_DAYS, type DayPoint } from '$lib/dashboard/series';
import type { DashboardHistory } from '$lib/dashboard/stats';
import { todayInZone } from './time';

/**
 * The daily history behind the dashboard's charts and deltas: one point per
 * local day per measure. Bucketing into ranges happens in
 * `$lib/dashboard/series`, in the browser. The day is derived `at time zone
 * <restaurant.timezone>`: grouped by UTC, a late Friday click in New York
 * lands on Saturday. The caller's `today` must come from the same zone.
 */

/** A margin over the two windows `series` compares, so neither end is clipped. */
const FETCH_DAYS = HISTORY_DAYS + 2;

/** Where every dashboard series' fetch begins, in SQL. */
export const historyStart = () => sql`now() - make_interval(days => ${FETCH_DAYS})`;

export interface HistoryScope {
  restaurantId: string;
  /** IANA zone from `restaurant.timezone`. */
  timezone: string;
  /** The welcome campaign, so the charts are scoped exactly as the headline figures are. */
  campaignId?: string;
}

/** Today in the restaurant's zone, as the `'YYYY-MM-DD'` the series work in. */
export function localToday(timezone: string, now = new Date()): string {
  return todayInZone(now, timezone).date;
}

/**
 * `<column> at time zone <tz>`, rendered as the local day. Exported so
 * everything grouping by local day buckets by this one expression. The zone
 * may be a column as well as a literal: the admin list joins
 * `restaurant.timezone` in.
 */
export const localDay = (column: AnyColumn, timezone: AnyColumn | string) =>
  sql<string>`to_char(${column} at time zone ${timezone}, 'YYYY-MM-DD')`;

/**
 * `group by`/`order by` the first selected column, by position. Repeating the
 * `localDay` expression does not work: Drizzle renders the column unqualified
 * in the select list and table-qualified in `group by`, and Postgres rejects
 * the mismatch.
 */
export const BY_DAY = sql`1`;

/**
 * The offers `scope` selects that were stamped at `stamp` since `since`, one
 * point per local day. `isNotNull` is implied by the window, and spelled out
 * so the partial `clicked_at is not null` index matches.
 */
export function offersByDay(
  stamp: typeof offer.clickedAt | typeof offer.redeemedAt,
  timezone: string,
  since: SQL,
  scope: SQL | undefined
) {
  return db
    .select({ day: localDay(stamp, timezone), value: sql<number>`count(*)::int` })
    .from(offer)
    .where(and(scope, isNotNull(stamp), gte(stamp, since)))
    .groupBy(BY_DAY)
    .orderBy(BY_DAY);
}

export async function dashboardHistory(scope: HistoryScope): Promise<DashboardHistory> {
  const { restaurantId, timezone, campaignId } = scope;
  const since = historyStart();
  const offers = and(
    eq(offer.restaurantId, restaurantId),
    campaignId ? eq(offer.campaignId, campaignId) : undefined
  );

  const [signups, clicks, redemptions, readings, [baseline]] = await Promise.all([
    db
      .select({ day: localDay(customer.createdAt, timezone), value: sql<number>`count(*)::int` })
      .from(customer)
      .where(and(eq(customer.restaurantId, restaurantId), gte(customer.createdAt, since)))
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),

    // First clicks only: `clicked_at` records the first tap.
    offersByDay(offer.clickedAt, timezone, since, offers),
    // Fetched for every restaurant; the page decides from `redemption` whether to draw it.
    offersByDay(offer.redeemedAt, timezone, since, offers),

    // Reduced to the last reading per day below, not `max`: a Google total can
    // fall when a review is deleted.
    db
      .select({
        day: localDay(reviewCountEntry.createdAt, timezone),
        value: reviewCountEntry.count
      })
      .from(reviewCountEntry)
      .where(
        and(eq(reviewCountEntry.restaurantId, restaurantId), gte(reviewCountEntry.createdAt, since))
      )
      .orderBy(asc(reviewCountEntry.createdAt)),

    db
      .select({ value: reviewCountEntry.count })
      .from(reviewCountEntry)
      .where(
        and(eq(reviewCountEntry.restaurantId, restaurantId), lt(reviewCountEntry.createdAt, since))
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

/** Collapses same-day readings to the last one taken, keeping day order. */
function lastPerDay(readings: readonly DayPoint[]): DayPoint[] {
  const byDay = new Map<string, number>();
  for (const reading of readings) byDay.set(reading.day, reading.value);
  return [...byDay].map(([day, value]) => ({ day, value }));
}
