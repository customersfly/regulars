import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  notExists,
  notInArray,
  or,
  sql
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './db';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerTemplate,
  restaurant
} from './db/schema';
import { fanOutRun, recipientColumns, type FanOutRecipient } from './fan-out';
import { referralRewardEmailFor, referralRewardSmsFor } from './referral-messages';
import { REFERRAL_DEFAULTS } from './referrals';
import {
  emailEligible,
  qualifiedAt,
  referralCampaign,
  referralJoin,
  sendsEmail,
  sendsSms,
  smsEligible
} from './sending';
import type { Budget, PassState, StageLimit } from './sequence';
import { isEmailConfigured } from './email/resend';
import { isSmsConfigured } from './sms/twilio';

/**
 * Referral rewards: when a friend uses their welcome gift, the guest who
 * invited them is issued the programme's offer and told about it. Part of the
 * hourly sequence, not the redeem action: provider calls do not belong on the
 * POST staff are watching, and the online door's stamp happens inside a
 * redirect. The cost is a reward up to an hour late.
 *
 * Each reward is a `campaign_run` of one recipient, keyed `{referrer}:{friend}`,
 * so the fan-out engine issues, claims, sends and settles it like any other run.
 * See docs/decisions.md, "A referral reward is a run of one".
 */

/** Rows per pass, like the sequence's own page. */
export const REWARD_PAGE = 15;

/**
 * How far back a friend's visit may lie and still pay out. Wide, unlike the
 * sequence's windows: the reward is a promise already made, so a restaurant
 * paused or switched off for a fortnight catches up when it comes back.
 */
export const REWARD_LOOKBACK_DAYS = 30;

/** Same pacing as the sequence it runs inside. */
const GAP_MS = 500;

export interface RewardSummary {
  /** Rewards selected as owed, summed over passes. */
  due: number;
  /** Rewards whose run this tick created, as opposed to adopted. */
  issued: number;
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /** A concurrent tick took the guest's last slot between the select and the claim. */
  capped: number;
  errors: number;
  /** The stage ended with work left: budget, deadline, or a rate limit. */
  stopped: boolean;
}

export const emptyRewards = (): RewardSummary => ({
  due: 0,
  issued: 0,
  sent: 0,
  failed: 0,
  sentSms: 0,
  failedSms: 0,
  capped: 0,
  errors: 0,
  stopped: false
});

/** The friend. `customer`, unaliased, is the referrer, so the eligibility fragments apply to them. */
const friend = alias(customer, 'friend');

/** The run that names one reward. Uuids carry no colon, so the key splits cleanly. */
export const rewardRunKey = (referrerId: string, friendId: string) => `${referrerId}:${friendId}`;

/** How many rewards this referrer holds a run for, as SQL over the referral campaign in scope. */
export function rewardsEarned(campaignId: unknown, referrerId: unknown) {
  return sql<number>`(select count(*)::int from ${campaignRun} r
    where r."campaign_id" = ${campaignId} and split_part(r."run_key", ':', 1) = ${referrerId})`;
}

/** Nothing sent, or tried, to the referrer on this channel for this reward. True while there is no run. */
function noRowOn(channel: 'email' | 'sms') {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(
        and(
          eq(message.runId, campaignRun.id),
          eq(message.customerId, customer.id),
          eq(message.channel, channel)
        )
      )
  );
}

/**
 * Rewards still owed, oldest visit first: no run yet and the referrer under the
 * cap, or a run this tick can still finish (a crash between the run and the
 * send, or a text that waited on the day's budget). A referrer reachable on no
 * channel is not selected, so they spend no slot.
 */
export async function dueRewards(now: Date, pass: PassState, limit = REWARD_PAGE) {
  const lookback = new Date(now.getTime() - REWARD_LOOKBACK_DAYS * 86_400_000);
  const channels = referralCampaign.channels;
  const arms = [
    isEmailConfigured() && !pass.emailThrottled
      ? and(inArray(channels, ['email', 'both']), emailEligible(), noRowOn('email'))
      : undefined,
    isSmsConfigured() && !pass.smsThrottled
      ? and(
          inArray(channels, ['sms', 'both']),
          smsEligible(),
          noRowOn('sms'),
          pass.smsExhausted.size > 0 ? notInArray(restaurant.id, [...pass.smsExhausted]) : undefined
        )
      : undefined
  ].filter(Boolean);
  if (arms.length === 0) return [];

  return (
    db
      .select({
        referrer: recipientColumns,
        friendId: friend.id,
        friendName: friend.name,
        restaurant,
        campaignId: referralCampaign.id,
        channels: referralCampaign.channels,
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
      .innerJoin(
        offerTemplate,
        eq(
          offerTemplate.id,
          sql`(select t."id" from ${offerTemplate} t
          where t."campaign_id" = ${referralCampaign.id} and t."retired_at" is null
          order by t."position", t."created_at" limit 1)`
        )
      )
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
            sql`${rewardsEarned(referralCampaign.id, customer.id)} < coalesce(${referralCampaign.rewardCap}, ${REFERRAL_DEFAULTS.cap})`
          ),
          arms.length > 1 ? or(...arms) : arms[0]
        )
      )
      .orderBy(asc(qualifiedAt()), asc(friend.id))
      .limit(limit)
  );
}

/**
 * Takes the run that is this reward, or finds the one already taken. Null when
 * the referrer is at the cap. One statement, so "one reward per friend" is
 * `campaign_run_key_uq`'s and needs no transaction. The cap is counted inside
 * it, on runs rather than offers, so a crash before the offer cannot miscount;
 * two overlapping ticks can still overshoot it by one (READ COMMITTED), which
 * is accepted. Born `done`: `campaign_run_live_uq` allows one running run per
 * campaign, and nothing resumes a reward.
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

  // Conflicted with a concurrent tick, or capped. The lookup tells which.
  const [winner] = await existing();
  return winner ? { id: winner.id, created: false } : null;
}

/**
 * Gives back a run that paid out nothing: no offer, no message. The cap counts
 * runs, so a run left behind by a referrer who became unreachable between the
 * select and the send would cost them a slot for nothing. The two NOT EXISTS
 * guards are what make this safe to call after any pass.
 */
export async function releaseRewardRun(runId: string): Promise<boolean> {
  const gone = await db.execute<{ id: string }>(sql`
    delete from ${campaignRun} r where r."id" = ${runId}
      and not exists (select 1 from ${offer} o where o."run_id" = r."id")
      and not exists (select 1 from ${message} m where m."run_id" = r."id")
    returning "id"
  `);
  return gone.rows.length > 0;
}

/**
 * Issues and delivers every reward that is owed, inside the sequence's budget.
 * Never throws for one reward. `limit` is the stage's share of the run.
 */
export async function runReferralRewards(
  origin: string,
  now: Date,
  budget: Budget,
  pass: PassState,
  limit: StageLimit
): Promise<RewardSummary> {
  const summary = emptyRewards();
  // A reward this tick could not finish stays owed and would head every page.
  const tried = new Set<string>();

  for (;;) {
    const rows = await dueRewards(now, pass);
    const fresh = rows.filter((r) => !tried.has(rewardRunKey(r.referrer.id, r.friendId)));
    summary.due += fresh.length;
    if (fresh.length === 0) return summary;

    for (const row of fresh) {
      tried.add(rewardRunKey(row.referrer.id, row.friendId));

      const mails = sendsEmail(row.channels) && isEmailConfigured() && !pass.emailThrottled;
      const texts =
        sendsSms(row.channels) &&
        isSmsConfigured() &&
        !pass.smsThrottled &&
        !pass.smsExhausted.has(row.restaurant.id);
      // The run claim, then a leg per channel at the sequence's own prices.
      const cost = 1 + (mails ? 1 : 0) + (texts ? 2 : 0);
      if (budget.units - limit.floor < cost || Date.now() >= limit.until) {
        summary.stopped = true;
        return summary;
      }

      try {
        const run = row.runId
          ? { id: row.runId, created: false }
          : await claimRewardRun({
              campaignId: row.campaignId,
              referrerId: row.referrer.id,
              friendId: row.friendId
            });
        budget.units -= 1;
        if (!run) {
          summary.capped++;
          continue;
        }
        if (run.created) summary.issued++;

        const context = (
          guest: FanOutRecipient,
          issued: { token: string; promoCode: string | null }
        ) => ({
          restaurantName: row.restaurant.name,
          name: guest.name,
          friendName: row.friendName,
          offerDescription: row.description,
          promoCode: issued.promoCode,
          offerToken: issued.token,
          redemption: row.restaurant.redemption,
          unsubscribeToken: guest.unsubscribeToken,
          contactEmail: row.restaurant.contactEmail,
          postalAddress: row.restaurant.address,
          slug: row.restaurant.slug,
          logoKey: row.restaurant.logoKey,
          accent: row.restaurant.accent,
          origin
        });

        // The engine's contract: the referrer is due while some open channel
        // has no row for this run. The engine asks again after the pass to
        // decide whether the run is drained; the run was born closed, so that
        // answer changes nothing, but it is the true one.
        const due = async () => {
          const rows = await db
            .select({ channel: message.channel })
            .from(message)
            .where(and(eq(message.runId, run.id), eq(message.customerId, row.referrer.id)));
          const reached = new Set(rows.map((r) => r.channel));
          const owed = (mails && !reached.has('email')) || (texts && !reached.has('sms'));
          return owed ? [row.referrer] : [];
        };
        const result = await fanOutRun(
          {
            runId: run.id,
            campaignId: row.campaignId,
            restaurantId: row.restaurant.id,
            label: 'referral-reward',
            due,
            offer: {
              templateId: row.templateId,
              description: row.description,
              promoCode: row.promoCode,
              orderingUrl: row.orderingUrl
            },
            email: !mails
              ? undefined
              : (guest, issued) => referralRewardEmailFor(context(guest, issued)),
            sms: !texts
              ? undefined
              : (guest, issued) => referralRewardSmsFor(context(guest, issued))
          },
          { limit: 1, deadline: limit.until, gapMs: GAP_MS }
        );

        // Nothing reached the referrer and nothing was issued: they became
        // unreachable between the select and the send. Give the slot back.
        if (run.created && result.attempted === 0 && (await releaseRewardRun(run.id))) {
          summary.issued--;
        }

        summary.sent += result.sent;
        summary.failed += result.failed;
        summary.sentSms += result.sentSms;
        summary.failedSms += result.failedSms;
        summary.errors += result.errors;
        budget.units -= result.attempted * (cost - 1);
        if (result.smsBudgetExhausted) pass.smsExhausted.add(row.restaurant.id);
        if (result.smsRateLimited) pass.smsThrottled = true;
        // The email limit is the whole account's, as it is for a broadcast.
        if (result.rateLimited) {
          pass.emailThrottled = true;
          summary.stopped = true;
          return summary;
        }
      } catch (e) {
        summary.errors++;
        budget.units -= 1;
        console.error(
          `referral-reward: ${row.referrer.id}/${row.friendId} failed: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    // A short page is the tail.
    if (rows.length < REWARD_PAGE) return summary;
  }
}
