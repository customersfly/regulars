import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { offer, offerItem, offerTemplate } from './db/schema';
import { BY_DAY, localDay } from './dashboard-history';
import type { DayPoint } from '$lib/dashboard/series';
import { parseRedemption, usedFor } from '$lib/redemption';

/**
 * How one campaign is doing, for the panel under its own messages.
 *
 * Deliberately narrower than `dashboard-history.ts`, which answers "how is the
 * restaurant doing" across every measure and half a year. This answers one
 * question about one campaign — did the offers it sent get their links used —
 * and the window is only as long as the chart beside it draws.
 *
 * The bucketing helpers come from `dashboard-history.ts` rather than being
 * written again here. A second `to_char(… at time zone …)` would be a second
 * answer to "which day was that click on?", and the two would disagree for
 * exactly the late-evening rows that module's header comment is about.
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
  /**
   * The rate over the count the restaurant's mode names (`usedFor`): clicks
   * for an online restaurant, redemptions for a counter, either-door use for
   * `both` — divided by `issued`, or null when nothing has been issued: there
   * is no rate against nothing, and 0% would read as "this is not working"
   * rather than "this has not run yet". Keyed on the mode rather than always
   * on `used` so a restaurant that switched modes does not have its old
   * door's stamps counted under the new door's label.
   */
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
  /** `restaurant.redemption`, as the column's string — decides which count the rate is over. */
  redemption: string;
}

/**
 * Counts and click rate for one campaign's offers, in one query.
 *
 * Scoped by `offer.campaignId`, which is what makes these the *campaign's*
 * numbers rather than the restaurant's — the welcome offer and a broadcast drop
 * both mint offers against the same restaurant, and an owner reading "43%" on
 * the birthday page must be reading birthdays.
 *
 * Split from `automationStats` because the campaigns *list* wants only these
 * figures. Fetching the daily series alongside them cost a second HTTP round
 * trip per automation — neon-http sends one per statement — for data the list
 * then dropped on the floor.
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
 * The same figures as `automationTotals`, per offer in the set — which of them
 * guests actually pick.
 *
 * Every guest is given every active offer as an option and takes one
 * (decisions.md §52), so the two sides of the table count different rows.
 * `issued` counts the `offer_item`s made from this template: how many guests
 * had it to choose. `used`, `clicked` and `redeemed` count the offers whose
 * pick is one of those items, joined through `offer.chosen_item_id` — and a
 * pick is written only by a door tap, so a picked offer is always a used one.
 * That is why `used` sums across the rows to the campaign's own `used`: each
 * guest who used their welcome gift used exactly one of these.
 *
 * Driven from the template side with LEFT JOINs, so an offer that has issued
 * nothing still appears — an owner who just added one needs to see it in the
 * list with a dash rather than not at all. A retired offer appears only while
 * it has history to show; retiring one that never went out simply removes it.
 * The pick join cannot fan out: an item belongs to one offer, and an offer
 * picks at most one item.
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
    // Active first, then the set's own order — the same order the owner's list
    // and the issuer read it in.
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
