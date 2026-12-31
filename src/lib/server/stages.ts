import { and, asc, count, eq, gt, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { alias, type PgSelect } from 'drizzle-orm/pg-core';
import { STAGE_TIMING, type StageKind, type StageTiming } from '#lib/stages.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  offer,
  offerItem,
  offerTemplate,
  restaurant,
  type CampaignType,
  type Channel,
  type MessageKind,
} from '#lib/server/db/schema.js';
import {
  emailReachable,
  notSentForOffer,
  offerAwaits,
  owedColumns,
  owedOn,
  restaurantAutomates,
  smsReachable,
  underTextLimit,
  type OpenChannels,
} from '#lib/server/eligibility.js';
import { DEFAULT_REWARD_CAP, type Gift, type GuestMessage } from '#lib/server/messages.js';
import { firstUsedAt } from '#lib/server/use-rule.js';

/**
 * The follow-up stages, one record each. The hourly selection and the owner's "who would this
 * text switch reach?" count are both built from the record, so they cannot disagree. Timing
 * lives in `#lib/stages.ts`, which the browser reads too.
 */

/** The restaurant's referral programme, joined beside the campaign that issued the offer. */
export const referralCampaign = alias(campaign, 'referral_campaign');

/** A campaign column that holds a send's channels: what a text switch moves. */
export type ChannelColumn = 'channels' | 'reminderChannels' | 'reviewChannels';

export interface StageRow {
  offer: { id: string; token: string; campaignId: string };
  customer: typeof customer.$inferSelect;
  restaurant: typeof restaurant.$inferSelect;
  owesEmail: boolean;
  owesSms: boolean;
  /** The offer's gifts, the pick alone once made. */
  gifts: Gift[];
  programmeId: string | null;
  /** The programme's reward as it reads today; null with no live gift. */
  reward: string | null;
  cap: number;
}

export interface Stage {
  kind: StageKind;
  timing: StageTiming;
  /** The campaign types whose offers it follows. */
  follows: readonly CampaignType[];
  /** Its text switch: a column of the issuing campaign, or of the referral programme. */
  textSwitch: { column: ChannelColumn; of: 'issuer' | 'referral' };
  /** What else must hold for the stage to apply at all. */
  applies?: SQL;
  message: (row: StageRow) => GuestMessage;
  /** The campaign its ledger rows go under: the offer's own, except the invite's. */
  ledgeredUnder: (row: StageRow) => string;
}

export const STAGES: Record<StageKind, Stage> = {
  /** While the gift is unused. A reward nobody has used is reminded of like any other gift. */
  reminder: {
    kind: 'reminder',
    timing: STAGE_TIMING.reminder,
    follows: ['welcome', 'birthday', 'referral'],
    textSwitch: { column: 'reminderChannels', of: 'issuer' },
    message: (row) => ({ kind: 'reminder', token: row.offer.token, gifts: row.gifts }),
    ledgeredUnder: (row) => row.offer.campaignId,
  },
  /** For every guest who used their welcome gift, invited or not. Needs a link to send them to. */
  'review-request': {
    kind: 'review-request',
    timing: STAGE_TIMING['review-request'],
    follows: ['welcome'],
    textSwitch: { column: 'reviewChannels', of: 'issuer' },
    applies: sql`coalesce(${restaurant.googleReviewUrl}, '') <> ''`,
    message: (row) => ({ kind: 'review-request', token: row.offer.token }),
    ledgeredUnder: (row) => row.offer.campaignId,
  },
  /**
   * For a guest who joined at the restaurant (a friend's link counts, a partner's code does
   * not), while the programme is on and has a reward to promise. Ledgered under the
   * programme, so its figures and its off switch are the programme's; the reward shares it.
   */
  'referral-invite': {
    kind: 'referral-invite',
    timing: STAGE_TIMING['referral-invite'],
    follows: ['welcome'],
    textSwitch: { column: 'channels', of: 'referral' },
    applies: sql`(coalesce(${referralCampaign.status} = 'active', false) and ${customer.partnerId} is null and ${rewardText()} is not null)`,
    message: (row) => ({
      kind: 'referral-invite',
      referralCode: row.customer.referralCode,
      reward: row.reward ?? '',
      cap: row.cap,
    }),
    ledgeredUnder: (row) => row.programmeId ?? row.offer.campaignId,
  },
};

/** The stage a text switch moves, or null when it moves the automation's own message. */
export function stageOfSwitch(type: CampaignType, column: ChannelColumn): StageKind | null {
  const stage = Object.values(STAGES).find(
    ({ textSwitch, follows }) =>
      textSwitch.column === column &&
      (textSwitch.of === 'referral' ? type === 'referral' : follows.includes(type)),
  );
  return stage?.kind ?? null;
}

// The programme's first live gift: what the invite promises.
function rewardText(): SQL<string | null> {
  return sql<string | null>`(select ${offerTemplate.description} from ${offerTemplate}
    where ${offerTemplate.campaignId} = ${referralCampaign.id} and ${offerTemplate.retiredAt} is null
    order by ${offerTemplate.position}, ${offerTemplate.createdAt} limit 1)`;
}

// One correlated subquery, not a join, so a row per offer stays a row per offer.
function giftsJson(): SQL<Gift[]> {
  return sql<Gift[]>`(select coalesce(json_agg(json_build_object(
      'description', ${offerItem.description},
      'promoCode', ${offerItem.promoCode}
    ) order by ${offerItem.position}, ${offerItem.id}), '[]'::json)
    from ${offerItem}
    where ${offerItem.offerId} = ${offer.id}
      and (${offer.chosenItemId} is null or ${offerItem.id} = ${offer.chosenItemId}))`;
}

const clockOf = (stage: Stage): SQL =>
  stage.timing.after === 'issue' ? sql`${offer.issuedAt}` : firstUsedAt();

const channelsOf = (stage: Stage) =>
  (stage.textSwitch.of === 'referral' ? referralCampaign : campaign)[stage.textSwitch.column];

/** `now - closes < clock <= now - opens`. */
function inWindow(stage: Stage, now: Date): SQL {
  const at = (ms: number) => new Date(now.getTime() - ms);
  return and(
    gt(clockOf(stage), at(stage.timing.closes)),
    lte(clockOf(stage), at(stage.timing.opens)),
  )!;
}

/** Whether it is inside the stage's hours at the restaurant now. */
function inHours(stage: Stage, now: Date): SQL | undefined {
  const { hours } = stage.timing;
  if (!hours) return undefined;
  const hour = sql`extract(hour from (${now.toISOString()}::timestamptz at time zone ${restaurant.timezone}))`;
  return sql`(${hour} >= ${hours.from} and ${hour} < ${hours.to})`;
}

/** What every question about a stage shares, over `withJoins`. */
function stageWhere(stage: Stage, now: Date): SQL {
  return and(
    inArray(campaign.type, stage.follows),
    offerAwaits(stage.kind),
    stage.applies,
    restaurantAutomates(),
    inWindow(stage, now),
  )!;
}

function withJoins<T extends PgSelect>(query: T) {
  return (
    query
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      // LEFT: only the invite needs a programme. `campaign_referral_uq` allows one, so no fan-out.
      .leftJoin(
        referralCampaign,
        and(
          eq(referralCampaign.restaurantId, restaurant.id),
          eq(referralCampaign.type, 'referral'),
        ),
      )
  );
}

/** The most rows one selection takes; the rest wait an hour, well inside every window. */
export const STAGE_BATCH = 1000;

/**
 * `deliver`'s re-check for an offer's follow-up or a reward's message, read fresh after the
 * claim: the guest may have used the gift or opted out since the select (skip), or the
 * restaurant may have been paused (release: still owed once it resumes).
 */
export async function stillOwed(
  kind: MessageKind,
  offerId: string,
  channel: Channel,
): Promise<'send' | 'skip' | 'release'> {
  const [row] = await db()
    .select({ paused: sql<boolean>`${restaurant.pausedAt} is not null` })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(
      and(
        eq(offer.id, offerId),
        offerAwaits(kind),
        channel === 'email' ? emailReachable() : smsReachable(),
      ),
    )
    .limit(1);
  if (!row) return 'skip';
  return row.paused ? 'release' : 'send';
}

/**
 * Offers owed `kind` now on a channel that is `open`, at every restaurant that automates,
 * oldest first on the stage's clock. One query per stage per run.
 */
export async function dueFor(kind: StageKind, now: Date, open: OpenChannels): Promise<StageRow[]> {
  const stage = STAGES[kind];
  const notSent = notSentForOffer(kind);
  return withJoins(
    db()
      .select({
        offer: { id: offer.id, token: offer.token, campaignId: offer.campaignId },
        customer,
        restaurant,
        ...owedColumns(channelsOf(stage), notSent),
        gifts: giftsJson(),
        programmeId: referralCampaign.id,
        reward: rewardText(),
        cap: sql<number>`coalesce(${referralCampaign.rewardCap}, ${DEFAULT_REWARD_CAP})::int`,
      })
      .from(offer)
      .$dynamic(),
  )
    .where(
      and(stageWhere(stage, now), inHours(stage, now), owedOn(channelsOf(stage), notSent, open)),
    )
    .orderBy(asc(clockOf(stage)), asc(offer.id))
    .limit(STAGE_BATCH);
}

/**
 * Guests inside the stage's window now who are owed its text: who switching its texts on would
 * reach on the next run, beyond guests from here on. Scoped to one restaurant, and to the
 * issuing automation where the stage follows several. The hours are left out: an invite held
 * for the morning is still owed.
 */
export async function countOwedTexts(
  kind: StageKind,
  scope: { restaurantId: string; campaignId?: string },
  now: Date,
): Promise<number> {
  const stage = STAGES[kind];
  const [{ n }] = await withJoins(db().select({ n: count() }).from(offer).$dynamic()).where(
    and(
      eq(offer.restaurantId, scope.restaurantId),
      scope.campaignId ? eq(offer.campaignId, scope.campaignId) : undefined,
      stageWhere(stage, now),
      smsReachable(),
      underTextLimit(),
      notSentForOffer(kind)('sms'),
    ),
  );
  return n;
}
