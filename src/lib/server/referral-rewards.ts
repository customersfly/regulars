import {
  and,
  asc,
  count,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias, type PgSelect } from 'drizzle-orm/pg-core';
import { REWARD_LOOKBACK_DAYS } from '#lib/stages.js';
import { DAY_MS } from '#lib/wall-clock.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  message,
  offer,
  offerTemplate,
  referralReward,
  restaurant,
  type Channel,
  type Customer,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { deliver, type Leg } from '#lib/server/delivery.js';
import { errorCode } from '#lib/server/error-code.js';
import {
  configuredChannels,
  owedColumns,
  owedOn,
  restaurantAutomates,
  smsReachable,
  type NotReached,
  type OpenChannels,
} from '#lib/server/eligibility.js';
import { compose, DEFAULT_REWARD_CAP } from '#lib/server/messages.js';
import { campaignGifts, giftsOf, issueOffer } from '#lib/server/offers.js';
import type { RunState } from '#lib/server/sequence.js';
import { referralCampaign, STAGE_BATCH, stillOwed } from '#lib/server/stages.js';
import { qualifiedAt } from '#lib/server/use-rule.js';

/**
 * Referral rewards: once a referred friend uses their welcome gift (by the restaurant's doors,
 * `qualifiedAt`), the guest who referred them is issued the programme's reward and told. Paid
 * by the hourly job, not the door: a provider call does not belong on the tap staff are
 * watching. `referral_reward_friend_uq` is the claim, so each friend pays out once, ever.
 */

const friend = alias(customer, 'friend');
const welcomeCampaign = alias(campaign, 'welcome_campaign');
const rewardOffer = alias(offer, 'reward_offer');

/** A reward owed now: none issued yet, or issued and still owed its message on a channel. */
export interface DueReward {
  restaurant: Restaurant;
  /** `customer` unaliased, so the eligibility fragments read the referrer. */
  referrer: Customer;
  friendId: string;
  friendName: string;
  programmeId: string;
  /** Null until the reward is claimed. */
  rewardOfferId: string | null;
  owesEmail: boolean;
  owesSms: boolean;
}

// No `referral-reward` row on the channel for the reward's offer; true while there is none.
const notRewarded: NotReached = (channel) =>
  sql`not exists (select 1 from ${message} m where m.offer_id = ${rewardOffer.id}
    and m.kind = 'referral-reward' and m.channel = ${channel})`;

/** Rewards the referrer in scope may still earn from the programme: its cap less those issued. */
function roomLeft(): SQL<number> {
  return sql<number>`(coalesce(${referralCampaign.rewardCap}, ${DEFAULT_REWARD_CAP})
    - (select count(*) from ${referralReward} earned
      where earned.referrer_id = ${customer.id} and earned.campaign_id = ${referralCampaign.id}))::int`;
}

function withJoins<T extends PgSelect>(query: T) {
  return query
    .innerJoin(
      customer,
      and(
        eq(customer.id, friend.referredByCustomerId),
        eq(customer.restaurantId, friend.restaurantId),
        ne(customer.id, friend.id),
      ),
    )
    .innerJoin(restaurant, eq(restaurant.id, friend.restaurantId))
    .innerJoin(
      welcomeCampaign,
      and(eq(welcomeCampaign.restaurantId, restaurant.id), eq(welcomeCampaign.type, 'welcome')),
    )
    .innerJoin(
      offer,
      and(eq(offer.customerId, friend.id), eq(offer.campaignId, welcomeCampaign.id)),
    )
    .innerJoin(
      referralCampaign,
      and(eq(referralCampaign.restaurantId, restaurant.id), eq(referralCampaign.type, 'referral')),
    )
    .leftJoin(referralReward, eq(referralReward.friendId, friend.id))
    .leftJoin(rewardOffer, eq(rewardOffer.rewardId, referralReward.id));
}

/**
 * A reward to pay or to tell of, over `withJoins`. A new one needs the referrer under the cap
 * and a gift to give; an issued one is told of only while unused, whichever channel is left.
 */
function rewardStands(now: Date): SQL {
  return and(
    eq(referralCampaign.status, 'active'),
    restaurantAutomates(),
    gt(qualifiedAt(), new Date(now.getTime() - REWARD_LOOKBACK_DAYS * DAY_MS)),
    lte(qualifiedAt(), now),
    or(
      and(
        isNull(referralReward.id),
        sql`${roomLeft()} > 0`,
        sql`exists (select 1 from ${offerTemplate} g where g.campaign_id = ${referralCampaign.id} and g.retired_at is null)`,
      ),
      and(
        eq(referralReward.referrerId, customer.id),
        isNull(rewardOffer.clickedAt),
        isNull(rewardOffer.redeemedAt),
      ),
    ),
  )!;
}

/**
 * Rewards owed on an `open` channel, oldest use first. A referrer reachable on no channel is not
 * selected, so spends no slot.
 */
export async function dueRewards(
  now: Date,
  open: OpenChannels = configuredChannels(),
): Promise<DueReward[]> {
  return withJoins(
    db()
      .select({
        restaurant,
        referrer: customer,
        friendId: friend.id,
        friendName: friend.name,
        programmeId: referralCampaign.id,
        rewardOfferId: rewardOffer.id,
        ...owedColumns(referralCampaign.channels, notRewarded),
      })
      .from(friend)
      .$dynamic(),
  )
    .where(and(rewardStands(now), owedOn(referralCampaign.channels, notRewarded, open)))
    .orderBy(asc(qualifiedAt()), asc(friend.id))
    .limit(STAGE_BATCH);
}

/**
 * The reward texts the next run would send if the programme's texts were on: each unused reward
 * not texted yet, and the new ones its referrer's cap leaves room for.
 */
export async function countOwedRewardTexts(
  restaurantId: string,
  now = new Date(),
): Promise<number> {
  const rows = await withJoins(
    db()
      .select({ referrerId: customer.id, issued: rewardOffer.id, room: roomLeft() })
      .from(friend)
      .$dynamic(),
  ).where(
    and(
      eq(friend.restaurantId, restaurantId),
      rewardStands(now),
      smsReachable(),
      notRewarded('sms'),
    ),
  );
  const fresh = new Map<string, number>();
  return rows.filter(({ referrerId, issued, room }) => {
    if (issued) return true;
    const nth = (fresh.get(referrerId) ?? 0) + 1;
    fresh.set(referrerId, nth);
    return nth <= room;
  }).length;
}

/**
 * Claims the reward and issues its offer in one transaction. Null when the friend's reward is
 * already claimed, the programme has no gift or the referrer reached the cap. The referrer's
 * row is locked first, so two callers paying them for different friends count each other's
 * rewards and the cap holds exactly.
 */
export async function claimReward(
  row: Pick<DueReward, 'restaurant' | 'referrer' | 'friendId' | 'programmeId'>,
): Promise<{ offerId: string } | null> {
  return db().transaction(async (tx) => {
    await tx
      .select({ id: customer.id })
      .from(customer)
      .where(eq(customer.id, row.referrer.id))
      .for('update');
    const [gift] = await campaignGifts(row.programmeId, tx);
    if (!gift) return null;
    const [claimed] = await tx.execute<{ id: string }>(
      sql`insert into ${referralReward} (id, restaurant_id, campaign_id, referrer_id, friend_id)
        select ${crypto.randomUUID()}, ${row.restaurant.id}, ${row.programmeId}, ${row.referrer.id}, ${row.friendId}
        where (select count(*) from ${referralReward} where referrer_id = ${row.referrer.id} and campaign_id = ${row.programmeId})
          < (select coalesce(reward_cap, ${DEFAULT_REWARD_CAP}) from ${campaign} where id = ${row.programmeId})
        on conflict (friend_id) do nothing
        returning id`,
      'objects',
    );
    if (!claimed) return null;
    const { offer: issued } = await issueOffer(tx, {
      restaurantId: row.restaurant.id,
      customerId: row.referrer.id,
      campaignId: row.programmeId,
      rewardId: claimed.id,
      templates: [gift],
    });
    return { offerId: issued.id };
  });
}

/**
 * Pays every reward owed, under the run's deadline and call budget. A reward is claimed only
 * when a leg can go now, so a closed channel, a passed deadline or a spent budget holds no slot.
 */
export async function payRewards(now: Date, origin: string, run: RunState): Promise<void> {
  await run.work(
    (open) => dueRewards(now, open),
    async (row) => {
      const channels = (['email', 'sms'] as const).filter(
        (channel) =>
          (channel === 'email' ? row.owesEmail : row.owesSms) &&
          run.sends(channel, row.restaurant.id),
      );
      if (channels.length === 0) return true;
      if (!run.inTime()) return false;
      try {
        return await payReward(row, channels, origin, run);
      } catch (e) {
        run.counts.errors += 1;
        console.error(
          `referral-rewards: the reward for friend ${row.friendId} failed: ${errorCode(e)}`,
        );
        return true;
      }
    },
  );
}

// One reward: its claim (when new) and a leg per channel. False once the deadline passed.
async function payReward(
  row: DueReward,
  channels: Channel[],
  origin: string,
  run: RunState,
): Promise<boolean> {
  const claimed = row.rewardOfferId ? null : await claimReward(row);
  const offerId = row.rewardOfferId ?? claimed?.offerId;
  if (!offerId) return true;
  if (claimed) run.counts.rewards += 1;
  const [[issued], [gift]] = await Promise.all([
    db().select({ token: offer.token }).from(offer).where(eq(offer.id, offerId)),
    giftsOf(offerId),
  ]);
  if (!issued || !gift) return true;
  const composed = compose(
    { kind: 'referral-reward', token: issued.token, gift, friendName: row.friendName },
    row.restaurant,
    row.referrer,
    origin,
  );
  for (const channel of channels) {
    if (!run.sends(channel, row.restaurant.id)) continue;
    if (!run.inTime()) return false;
    const leg: Leg = {
      channel,
      kind: 'referral-reward',
      restaurant: row.restaurant,
      customer: row.referrer,
      campaignId: row.programmeId,
      offerId,
      message: composed,
      recheck: () => stillOwed('referral-reward', offerId, channel),
    };
    run.record(leg, await deliver(leg, run.budget));
  }
  return true;
}

/** The programme's funnel, all time: guests invited, friends who joined, used their gift, paid for. */
export interface ReferralFunnel {
  /** Guests sent an invite, each once whatever the channels. */
  invited: number;
  /** Guests who joined through a friend's link. */
  joined: number;
  /** Of those, the ones whose welcome gift counts as used: what earns a reward. Not capped. */
  qualified: number;
  /** Rewards issued. */
  rewarded: number;
}

export async function referralFunnel(restaurantId: string): Promise<ReferralFunnel> {
  const [row] = await db()
    .select({
      joined: count(customer.id),
      qualified: sql<number>`(count(*) filter (where ${qualifiedAt()} is not null))::int`,
      invited: sql<number>`(select count(distinct m.customer_id)::int from ${message} m
        where m.restaurant_id = ${restaurantId} and m.kind = 'referral-invite' and m.status = 'sent')`,
      rewarded: sql<number>`(select count(*)::int from ${referralReward} r where r.restaurant_id = ${restaurantId})`,
    })
    .from(customer)
    .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
    .leftJoin(
      welcomeCampaign,
      and(eq(welcomeCampaign.restaurantId, restaurant.id), eq(welcomeCampaign.type, 'welcome')),
    )
    .leftJoin(
      offer,
      and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaign.id)),
    )
    .where(and(eq(customer.restaurantId, restaurantId), isNotNull(customer.referredByCustomerId)));
  return row;
}
