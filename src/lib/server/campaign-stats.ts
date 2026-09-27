import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, offer, offerItem, offerTemplate } from './db/schema';
import { offersByDay } from './dashboard-history';
import type { DayPoint } from '$lib/dashboard/series';
import type { Redemption } from '$lib/redemption';
import { AUTOMATION_TYPES, firstActiveOfferText, type AutomationType } from './automations';
import { countUsed, useRate } from './use-rule';

/**
 * How campaigns are doing. The daily series is `offersByDay`, the dashboard's
 * own, so both agree on which day a late-evening click fell on.
 */

/** Days fetched for the series: the chart's 30, plus margin at the edges. */
const WINDOW_DAYS = 35;

export interface AutomationTotals {
  /** Offers issued, all time. */
  issued: number;
  clicked: number;
  /** Redeemed in store, in front of staff. */
  redeemed: number;
  /** Used through the doors the restaurant has, each offer once (`use-rule`). */
  used: number;
  /** `used / issued`; null when nothing has been issued. */
  rate: number | null;
}

export interface AutomationStats extends AutomationTotals {
  /** Clicks by local day, for the chart. Days with none are absent. */
  clicks: DayPoint[];
  redemptions: DayPoint[];
}

export interface StatsScope {
  campaignId: string;
  /** IANA zone from `restaurant.timezone`. */
  timezone: string;
  /** The restaurant's doors: decide what counts as used. */
  redemption: Redemption;
}

/**
 * Clicked, redeemed and used, the one definition of a campaign's figures. Every
 * count is of `offer.id`, so a LEFT JOIN that found no offer counts nothing.
 */
function offerCounts(redemption: Redemption) {
  return {
    clicked: sql<number>`count(${offer.id}) filter (where ${offer.clickedAt} is not null)::int`,
    redeemed: sql<number>`count(${offer.id}) filter (where ${offer.redeemedAt} is not null)::int`,
    used: countUsed(redemption)
  };
}

/** Counts and rate for one campaign's offers, and its daily series for the chart. */
export async function automationStats(scope: StatsScope): Promise<AutomationStats> {
  const since = sql`now() - make_interval(days => ${WINDOW_DAYS})`;
  const campaignOffers = eq(offer.campaignId, scope.campaignId);

  const [[totals], clicks, redemptions] = await Promise.all([
    db
      .select({ issued: sql<number>`count(${offer.id})::int`, ...offerCounts(scope.redemption) })
      .from(offer)
      .where(campaignOffers),
    offersByDay(offer.clickedAt, scope.timezone, since, campaignOffers),
    offersByDay(offer.redeemedAt, scope.timezone, since, campaignOffers)
  ]);

  return { ...totals, rate: useRate(totals), clicks, redemptions };
}

/** One offer in an automation's set, all time. */
export interface OfferStat extends AutomationTotals {
  /** Offers that picked this one, through whichever door. Sums to the guests who chose. */
  picked: number;
  templateId: string;
  position: number;
  description: string;
  retiredAt: Date | null;
}

/**
 * The same figures per offer in the set. `issued` counts the `offer_item`s made
 * from the template (guests who had it to choose); the rest count the offers
 * that picked it. A retired offer appears only while it has history.
 */
export async function offerStats(scope: StatsScope): Promise<OfferStat[]> {
  const rows = await db
    .select({
      templateId: offerTemplate.id,
      position: offerTemplate.position,
      description: offerTemplate.description,
      retiredAt: offerTemplate.retiredAt,
      issued: sql<number>`count(${offerItem.id})::int`,
      picked: sql<number>`count(${offer.id})::int`,
      ...offerCounts(scope.redemption)
    })
    .from(offerTemplate)
    .leftJoin(offerItem, eq(offerItem.templateId, offerTemplate.id))
    .leftJoin(offer, eq(offer.chosenItemId, offerItem.id))
    .where(eq(offerTemplate.campaignId, scope.campaignId))
    .groupBy(offerTemplate.id)
    .having(sql`count(${offerItem.id}) > 0 or ${offerTemplate.retiredAt} is null`)
    .orderBy(sql`${offerTemplate.retiredAt} is not null`, asc(offerTemplate.position));

  return rows.map((row) => ({ ...row, rate: useRate(row) }));
}

/** An automation as the campaigns list shows it. */
export interface AutomationCard extends AutomationTotals {
  type: AutomationType;
  campaignId: string;
  status: string;
  /** `campaign.channels` verbatim: 'sms' alone must not read as "Email and text". */
  channels: string;
  /** The first offer in the set, and how many a guest picks from. */
  description: string;
  offerCount: number;
}

/** Every automation of a restaurant that can issue, with its figures, in one query. */
export async function automationCards(
  restaurantId: string,
  redemption: Redemption
): Promise<AutomationCard[]> {
  const rows = await db
    .select({
      type: sql<AutomationType>`${campaign.type}`,
      campaignId: campaign.id,
      status: campaign.status,
      channels: campaign.channels,
      description: firstActiveOfferText(campaign.id),
      offerCount: db.$count(
        offerTemplate,
        and(eq(offerTemplate.campaignId, campaign.id), isNull(offerTemplate.retiredAt))
      ),
      issued: sql<number>`count(${offer.id})::int`,
      ...offerCounts(redemption)
    })
    .from(campaign)
    .leftJoin(offer, eq(offer.campaignId, campaign.id))
    .where(
      and(eq(campaign.restaurantId, restaurantId), inArray(campaign.type, [...AUTOMATION_TYPES]))
    )
    .groupBy(campaign.id);

  // A set with every offer retired cannot issue, so it is not shown.
  return rows.flatMap(({ description, ...row }) =>
    description === null ? [] : [{ ...row, description, rate: useRate(row) }]
  );
}
