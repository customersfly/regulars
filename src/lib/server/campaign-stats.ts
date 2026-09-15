import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { offer, offerItem, offerTemplate } from './db/schema';
import { BY_DAY, localDay } from './dashboard-history';
import type { DayPoint } from '$lib/dashboard/series';
import { parseRedemption, usedFor } from '$lib/redemption';

/**
 * How one campaign is doing. The bucketing helpers come from
 * `dashboard-history.ts`: a second `to_char(… at time zone …)` would be a
 * second answer to which day a late-evening click fell on.
 */

/** Days fetched for the series: the chart's 30, plus margin at the edges. */
const WINDOW_DAYS = 35;

export interface AutomationTotals {
  /** Offers this campaign has issued, all time. */
  issued: number;
  /** How many of them had their tracked ordering link clicked. */
  clicked: number;
  /** How many were redeemed in store, in front of staff. */
  redeemed: number;
  /** How many were used through either door, each offer counted once. */
  used: number;
  /** The count the restaurant's mode names (`usedFor`) over `issued`; null when nothing has been issued. */
  rate: number | null;
}

export interface AutomationStats extends AutomationTotals {
  /** One point per local day, for the chart. Days with none are absent. */
  clicks: DayPoint[];
  /** In-store redemptions by local day, the same way. */
  redemptions: DayPoint[];
}

export interface StatsScope {
  campaignId: string;
  /** IANA zone from `restaurant.timezone`. */
  timezone: string;
  /** `restaurant.redemption`, as the column's string: decides which count the rate is over. */
  redemption: string;
}

/**
 * Counts and rate for one campaign's offers, in one query. Split from
 * `automationStats` because the campaigns list wants only these, and neon-http
 * sends one HTTP round trip per statement.
 */
export async function automationTotals(scope: StatsScope): Promise<AutomationTotals> {
  const { campaignId } = scope;

  const [totals] = await db
    .select({
      issued: sql<number>`count(*)::int`,
      clicked: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)::int`,
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)::int`,
      used: sql<number>`count(*) filter (where ${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)::int`
    })
    .from(offer)
    .where(eq(offer.campaignId, campaignId));

  const issued = totals?.issued ?? 0;
  const clicked = totals?.clicked ?? 0;
  const redeemed = totals?.redeemed ?? 0;
  const used = totals?.used ?? 0;
  const mode = parseRedemption(scope.redemption) ?? 'online';
  return {
    issued,
    clicked,
    redeemed,
    used,
    rate: issued > 0 ? usedFor(mode, { clicked, redeemed, used }) / issued : null
  };
}

/** How one offer in an automation's set is doing, all time. */
export interface OfferStat extends AutomationTotals {
  templateId: string;
  /** Where it sits in the set, and what the guest is shown. */
  position: number;
  description: string;
  /** Set once the owner retired it: no longer issued, figures kept. */
  retiredAt: Date | null;
}

/**
 * The same figures per offer in the set. `issued` counts the `offer_item`s made
 * from the template (guests who had it to choose); `used`, `clicked` and
 * `redeemed` count the offers that picked it, through `offer.chosen_item_id`.
 * LEFT JOINs from the template side, so an offer that has issued nothing still
 * appears; a retired one only while it has history.
 */
export async function offerStats(scope: StatsScope): Promise<OfferStat[]> {
  const mode = parseRedemption(scope.redemption) ?? 'online';
  const rows = await db
    .select({
      templateId: offerTemplate.id,
      position: offerTemplate.position,
      description: offerTemplate.description,
      retiredAt: offerTemplate.retiredAt,
      issued: sql<number>`count(${offerItem.id})::int`,
      clicked: sql<number>`count(${offer.id}) filter (where ${offer.clickedAt} is not null)::int`,
      redeemed: sql<number>`count(${offer.id}) filter (where ${offer.redeemedAt} is not null)::int`,
      used: sql<number>`count(${offer.id})::int`
    })
    .from(offerTemplate)
    .leftJoin(offerItem, eq(offerItem.templateId, offerTemplate.id))
    .leftJoin(offer, eq(offer.chosenItemId, offerItem.id))
    .where(eq(offerTemplate.campaignId, scope.campaignId))
    .groupBy(offerTemplate.id)
    .having(sql`count(${offerItem.id}) > 0 or ${offerTemplate.retiredAt} is null`)
    // Active first, then the set's own order.
    .orderBy(sql`${offerTemplate.retiredAt} is not null`, asc(offerTemplate.position));

  return rows.map((row) => ({
    ...row,
    rate:
      row.issued > 0
        ? usedFor(mode, { clicked: row.clicked, redeemed: row.redeemed, used: row.used }) /
          row.issued
        : null
  }));
}

/** The totals, plus the daily series the automation's own page charts. */
export async function automationStats(scope: StatsScope): Promise<AutomationStats> {
  const { campaignId, timezone } = scope;
  const clickDay = localDay(offer.clickedAt, timezone);
  const redemptionDay = localDay(offer.redeemedAt, timezone);
  const window = sql`now() - make_interval(days => ${WINDOW_DAYS})`;

  const [totals, clicks, redemptions] = await Promise.all([
    automationTotals(scope),
    db
      .select({ day: clickDay, value: sql<number>`count(*)::int` })
      .from(offer)
      .where(
        and(
          eq(offer.campaignId, campaignId),
          isNotNull(offer.clickedAt),
          gte(offer.clickedAt, window)
        )
      )
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),
    db
      .select({ day: redemptionDay, value: sql<number>`count(*)::int` })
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

  return { ...totals, clicks, redemptions };
}
