import { and, asc, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './db';
import { campaign, campaignRun, customer, offer, offerTemplate, restaurant } from './db/schema';
import { firstActiveOfferId } from './automations';
import { claimLedger, sendBudget, type Channel } from './delivery';
import { issueRunOffer } from './fan-out';
import { compose } from './messages';
import { emptyStage, type Pass, type StageSummary } from './pass';
import { programmeRewardCap, REFERRAL_DEFAULTS } from './referrals';
import {
  notSentInRun,
  owedColumns,
  owedOn,
  referralCampaign,
  referralJoin,
  type OpenChannels
} from './sending';
import { SEQUENCE_PAGE } from './stages';
import { qualifiedAt } from './use-rule';
import { logError } from './log';
import { DAY_MS } from '#lib/wall-clock.js';

/**
 * Referral rewards: when a friend uses their welcome gift, the guest who
 * invited them is issued the programme's offer and told about it. Part of the
 * hourly sequence, not the redeem action: provider calls do not belong on the
 * POST staff are watching, and the online door's stamp happens inside a
 * redirect. The cost is a reward up to an hour late.
 *
 * Each reward is a `campaign_run` of one recipient, keyed `{referrer}:{friend}`.
 * See docs/decisions.md, "A referral reward is a run of one".
 */

/**
 * How far back a friend's visit may lie and still pay out. Wide, unlike the
 * sequence's windows: the reward is a promise already made, so a restaurant
 * paused or switched off for a fortnight catches up when it comes back.
 */
const REWARD_LOOKBACK_DAYS = 30;

export interface RewardSummary extends StageSummary {
  /** Rewards whose run this pass created, as opposed to finished. */
  issued: number;
  /** A concurrent pass took the guest's last slot between the select and the claim. */
  capped: number;
}

/** The friend. `customer`, unaliased, is the referrer, so the eligibility fragments apply to them. */
const friend = alias(customer, 'friend');

/** The run that names one reward. Uuids carry no colon, so the key splits cleanly. */
export const rewardRunKey = (referrerId: string, friendId: string) => `${referrerId}:${friendId}`;

/**
 * The friend a reward's run is keyed on, by name, as SQL over a joined
 * `campaign_run`. Null once they have left the list.
 */
export function rewardFriendName() {
  return sql<string | null>`(select f."name" from ${customer} f
    where f."id" = split_part("campaign_run"."run_key", ':', 2))`;
}

/** How many rewards this referrer holds a run for, as SQL over the referral campaign in scope. */
export function rewardsEarned(campaignId: unknown, referrerId: unknown) {
  return sql<number>`(select count(*)::int from ${campaignRun} r
    where r."campaign_id" = ${campaignId} and split_part(r."run_key", ':', 1) = ${referrerId})`;
}

/** Nothing sent, or tried, to the referrer on this channel for this reward. True while there is no run. */
const notSent = notSentInRun(campaignRun.id);

/**
 * Rewards still owed on an `open` channel, oldest visit first: no run yet and
 * the referrer under the cap, or a run a pass could not finish (a crash
 * between the run and the send, or a text that waited on the day's budget). A
 * referrer reachable on no channel is not selected, so they spend no slot.
 */
export async function dueRewards(now: Date, open: OpenChannels, page = SEQUENCE_PAGE) {
  const lookback = new Date(now.getTime() - REWARD_LOOKBACK_DAYS * DAY_MS);
  return (
    db
      .select({
        referrer: {
          id: customer.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          unsubscribeToken: customer.unsubscribeToken
        },
        ...owedColumns(referralCampaign.channels, notSent),
        friendId: friend.id,
        friendName: friend.name,
        restaurant,
        campaignId: referralCampaign.id,
        runId: campaignRun.id,
        templateId: offerTemplate.id,
        description: offerTemplate.description,
        promoCode: offerTemplate.promoCode,
        orderingUrl: offerTemplate.orderingUrl
      })
      .from(friend)
      .innerJoin(customer, eq(customer.id, friend.referredByCustomerId))
      // The friend's welcome offer: `offer_customer_active_uq` gives them at most one.
      .innerJoin(offer, eq(offer.customerId, friend.id))
      .innerJoin(campaign, and(eq(campaign.id, offer.campaignId), eq(campaign.type, 'welcome')))
      .innerJoin(restaurant, eq(restaurant.id, friend.restaurantId))
      .innerJoin(referralCampaign, referralJoin())
      // The reward is one offer by policy: the first active one, as the owner's page reads it.
      .innerJoin(offerTemplate, eq(offerTemplate.id, firstActiveOfferId(referralCampaign.id)))
      .leftJoin(
        campaignRun,
        and(
          eq(campaignRun.campaignId, referralCampaign.id),
          eq(campaignRun.runKey, sql`${customer.id} || ':' || ${friend.id}`)
        )
      )
      .where(
        and(
          eq(referralCampaign.status, 'active'),
          eq(restaurant.isDemo, false),
          isNull(restaurant.pausedAt),
          // Null while the friend has not used their gift through a door that counts.
          gt(qualifiedAt(), lookback),
          or(
            isNotNull(campaignRun.id),
            sql`${rewardsEarned(referralCampaign.id, customer.id)} < ${programmeRewardCap()}`
          ),
          owedOn(referralCampaign.channels, notSent, open)
        )
      )
      .orderBy(asc(qualifiedAt()), asc(friend.id))
      .limit(page)
  );
}

type DueReward = Awaited<ReturnType<typeof dueRewards>>[number];

/**
 * Takes the run that is this reward, or finds the one already taken. Null when
 * the referrer is at the cap. One statement, so "one reward per friend" is
 * `campaign_run_key_uq`'s and needs no transaction. The cap is counted inside
 * it, on runs rather than offers, so a crash before the offer cannot miscount;
 * two overlapping passes can still overshoot it by one (READ COMMITTED), which
 * is accepted. Born `done`: `campaign_run_live_uq` allows one running run per
 * campaign, and a reward's run needs no lifecycle.
 */
export async function claimRewardRun(args: {
  campaignId: string;
  referrerId: string;
  friendId: string;
}): Promise<{ id: string; created: boolean } | null> {
  const key = rewardRunKey(args.referrerId, args.friendId);
  const existing = () =>
    db
      .select({ id: campaignRun.id })
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, args.campaignId), eq(campaignRun.runKey, key)))
      .limit(1);

  const [already] = await existing();
  if (already) return { id: already.id, created: false };

  const id = crypto.randomUUID();
  const created = await db.execute<{ id: string }>(sql`
    insert into ${campaignRun}
      ("id", "campaign_id", "status", "planned_recipients", "run_key", "finished_at")
    select ${id}, ${args.campaignId}, 'done', 1, ${key}, now()
    where ${rewardsEarned(args.campaignId, args.referrerId)} < (
      select coalesce(c."reward_cap", ${REFERRAL_DEFAULTS.cap}) from ${campaign} c
      where c."id" = ${args.campaignId}
    )
    on conflict ("campaign_id", "run_key") where run_key is not null do nothing
    returning "id"
  `);
  if (created.rows.length > 0) return { id, created: true };

  // Conflicted with a concurrent pass, or capped. The lookup tells which.
  const [winner] = await existing();
  return winner ? { id: winner.id, created: false } : null;
}

/**
 * Issues and delivers every reward that is owed, under the sequence's pass
 * until `until`, its share of the clock, a page of `page` at a time. Never
 * throws for one reward.
 */
export async function runReferralRewards(
  origin: string,
  now: Date,
  pass: Pass,
  until: number,
  page = SEQUENCE_PAGE
): Promise<RewardSummary> {
  const summary: RewardSummary = { ...emptyStage(), issued: 0, capped: 0 };
  // A reward this pass could not finish stays owed and would head every page.
  const tried = new Set<string>();

  for (;;) {
    const rows = await dueRewards(now, pass.open(), page);
    const fresh = rows.filter((r) => !tried.has(rewardRunKey(r.referrer.id, r.friendId)));
    summary.due += fresh.length;
    if (fresh.length === 0) return summary;

    for (const row of fresh) {
      tried.add(rewardRunKey(row.referrer.id, row.friendId));
      // Before the run is taken: a run claimed and not sent holds a slot until the next pass.
      if (!pass.before(until)) {
        summary.stopped = true;
        return summary;
      }
      try {
        if (!(await payReward(row, { origin, pass, until, summary }))) {
          summary.stopped = true;
          return summary;
        }
      } catch (e) {
        summary.errors++;
        logError(`referral-reward: ${row.referrer.id}/${row.friendId} failed`, e);
      }
    }

    // A short page is the tail.
    if (rows.length < page) return summary;
  }
}

/** One reward: its run, its offer, and a leg per channel it is owed on. False when the clock ran out. */
async function payReward(
  row: DueReward,
  ctx: { origin: string; pass: Pass; until: number; summary: RewardSummary }
): Promise<boolean> {
  const { pass, summary } = ctx;
  const restaurantId = row.restaurant.id;
  const email = row.owesEmail && pass.sendsOn('email', restaurantId);
  const sms = row.owesSms && pass.sendsOn('sms', restaurantId);
  // The restaurant's texts ran out a row ago: nothing to send, so no run to take.
  if (!email && !sms) return true;

  const run = row.runId
    ? { id: row.runId, created: false }
    : await claimRewardRun({
        campaignId: row.campaignId,
        referrerId: row.referrer.id,
        friendId: row.friendId
      });
  if (!run) {
    summary.capped++;
    return true;
  }
  if (run.created) summary.issued++;

  const issued = await issueRunOffer(
    {
      restaurantId,
      customerId: row.referrer.id,
      campaignId: row.campaignId,
      runId: run.id
    },
    {
      templateId: row.templateId,
      description: row.description,
      promoCode: row.promoCode,
      orderingUrl: row.orderingUrl
    }
  );
  const composed = compose(
    {
      type: 'referral-reward',
      offer: issued,
      gift: { description: row.description, promoCode: issued.promoCode },
      friendName: row.friendName
    },
    row.restaurant,
    row.referrer,
    ctx.origin
  );
  const ledger = (channel: Channel) =>
    claimLedger({
      channel,
      kind: 'initial',
      restaurantId,
      customerId: row.referrer.id,
      campaignId: row.campaignId,
      runId: run.id,
      offerId: issued.id
    });

  if (email) {
    const inTime = await pass.send(summary, ctx.until, restaurantId, {
      channel: 'email',
      to: row.referrer.email,
      render: composed.email,
      ledger: ledger('email')
    });
    if (!inTime) return false;
  }
  if (sms) {
    return pass.send(summary, ctx.until, restaurantId, {
      channel: 'sms',
      phone: row.referrer.phone,
      customerId: row.referrer.id,
      budget: sendBudget(restaurantId),
      render: composed.sms,
      ledger: ledger('sms')
    });
  }
  return true;
}
