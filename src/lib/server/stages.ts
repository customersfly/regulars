import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  sql,
  type SQL
} from 'drizzle-orm';
import type { PgColumn, PgSelect } from 'drizzle-orm/pg-core';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import { firstActiveOfferText } from './automations';
import type { Channel, ScheduledKind } from './delivery';
import type { Message } from './messages';
import { giftsToShow, offerItemsJson, parseItems } from './offer-items';
import { programmeRewardCap } from './referrals';
import {
  configuredChannels,
  inReferralProgramme,
  offerAwaits,
  owedColumns,
  owedOn,
  referralCampaign,
  referralJoin,
  smsEligible,
  type OpenChannels
} from './sending';
import { firstUsedAt } from './use-rule';
import { DAY_MS, HOUR_MS } from '#lib/wall-clock.js';

/**
 * The follow-up stages of the message sequence, each described once: which
 * campaigns' offers it follows, its window, what else it needs, which switch
 * sends it by text and what it says. The hourly job's selection, its age-out
 * count and the campaigns page's "who would this switch text?" are all
 * derived from these records, so none of them can drift from the others.
 * See docs/decisions.md, "Each follow-up stage has its own channel column".
 */

/** Rows per page of a stage, unless a test asks for fewer. The pass's clock bounds the run. */
export const SEQUENCE_PAGE = 15;

/**
 * The restaurant's local hours a referral invite may go out in, [from, to). It
 * follows a meal by an hour, so without this a late dinner is a text at
 * midnight. Held, not dropped: the window is a day deep and the night twelve
 * hours, so the guest is picked up by the first pass of the next morning.
 */
export const INVITE_HOURS = { from: 9, to: 21 } as const;

/** The instant `ms` before `now`. */
const ago = (now: Date, ms: number) => new Date(now.getTime() - ms);

/** The reward a guest is promised: the programme's first active offer, as the owner's page reads it. */
const rewardDescription = firstActiveOfferText(referralCampaign.id);

/** Whether it is daytime at the restaurant (`INVITE_HOURS`), as SQL. Needs `restaurant` joined. */
function inviteHours(now: Date) {
  // An ISO string, not the Date: a raw `sql` parameter has no column to encode it.
  const hour = sql`extract(hour from (${now.toISOString()}::timestamptz at time zone ${restaurant.timezone}))`;
  return sql<boolean>`(${hour} >= ${INVITE_HOURS.from} and ${hour} < ${INVITE_HOURS.to})`;
}

/** `lower < clock <= upper`. */
const between = (clock: SQL, lower: Date, upper: Date) => and(gt(clock, lower), lte(clock, upper));

interface StageRecord {
  /** The campaign types whose offers it follows up on. */
  follows: readonly string[];
  /** The column its text switch moves. The invite's is the programme's own, shared with the reward. */
  knob: PgColumn;
  /** The clock its window runs on, which is also the page's order. */
  clock: SQL;
  /**
   * The window at `now`, on the stage's clock. Plain UTC, no timezone
   * conversion: each window is anchored to something the guest did at a local
   * hour. Bounded below as well as above, or the first run after downtime would
   * mail every unclicked offer ever issued; an offer past the lower bound never
   * gets that stage. See docs/decisions.md, "The reminder window is three days wide".
   */
  window: (now: Date) => { from: Date; to: Date };
  /** What else the stage needs to apply at all. */
  applies?: SQL;
  /** When a pass may send, beyond who is inside the window. */
  sendable?: (now: Date) => SQL;
  /** What the stage says to the guest. */
  message: (row: StageRow) => Message;
  /** The campaign the send is ledgered under: the offer's own, except the invite's. */
  ledgeredUnder: (row: StageRow) => string;
}

export const STAGES: Record<ScheduledKind, StageRecord> = {
  /** Four to seven days after issue, while the gift is still unused. */
  reminder: {
    // A reward nobody has used is reminded of like any other gift.
    follows: ['welcome', 'birthday', 'referral'],
    knob: campaign.reminderChannels,
    clock: sql`${offer.issuedAt}`,
    window: (now) => ({ from: ago(now, 7 * DAY_MS), to: ago(now, 4 * DAY_MS) }),
    message: (row) => ({
      type: 'reminder',
      offer: row.offer,
      gifts: giftsToShow(row.items, row.offer.chosenItemId)
    }),
    ledgeredUnder: (row) => row.offer.campaignId
  },

  /**
   * One to three days after the guest first used their gift, anchored on the
   * earlier door, so a guest who did both is asked once. The same for every
   * guest, invited or not. Needs a Google review link to send them to.
   */
  'review-request': {
    follows: ['welcome'],
    knob: campaign.reviewChannels,
    clock: firstUsedAt,
    window: (now) => ({ from: ago(now, 3 * DAY_MS), to: ago(now, DAY_MS) }),
    applies: isNotNull(restaurant.googleReviewUrl),
    message: (row) => ({ type: 'review-request', offer: row.offer }),
    ledgeredUnder: (row) => row.offer.campaignId
  },

  /**
   * An hour to a day after first use, for a guest who joined at the restaurant,
   * while the programme is on and has a reward to promise. No review link is
   * asked for: a restaurant without one still has friends to invite. Ledgered
   * under the programme, so its figures and its off switch are the programme's.
   */
  'referral-invite': {
    follows: ['welcome'],
    knob: referralCampaign.channels,
    clock: firstUsedAt,
    // From an hour after the visit, which on an hourly job is one to two, and
    // closing where the review request opens, so one pass never owes a guest
    // both. See docs/decisions.md, "The referral invite ends where the review
    // request begins".
    window: (now) => ({ from: ago(now, DAY_MS), to: ago(now, HOUR_MS) }),
    applies: and(inReferralProgramme(), isNotNull(rewardDescription)),
    // The hours say when this pass may send, not who is inside the window.
    sendable: inviteHours,
    message: (row) => ({
      type: 'referral-invite',
      referralCode: row.customer.referralCode,
      // Non-null by `applies`.
      reward: row.reward!,
      cap: row.cap
    }),
    ledgeredUnder: (row) => row.programmeId!
  }
};

/** Whether a stage follows offers issued by campaigns of this type. */
export function stageFollows(kind: ScheduledKind, type: string): boolean {
  return STAGES[kind].follows.includes(type);
}

/**
 * No row for this stage on this channel yet, in any state. A `failed` row is a
 * claim too, and keeps its offer off every page by design: that guest belongs
 * to the admin retry worklist. Uses `message_offer_kind_idx` on (offerId, kind).
 */
function notSent(kind: ScheduledKind) {
  return (channel: Channel) =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(message)
        .where(
          and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, channel))
        )
    );
}

/**
 * What every question about a stage shares: the campaigns it follows, the
 * engagement it follows, what it needs to apply, and restaurants that send at
 * all. The demo never sends follow-ups. Needs `withStageJoins`'s joins.
 */
function stageWhere(kind: ScheduledKind) {
  const stage = STAGES[kind];
  return and(
    inArray(campaign.type, [...stage.follows]),
    offerAwaits(kind),
    stage.applies,
    eq(restaurant.isDemo, false),
    isNull(restaurant.pausedAt)
  );
}

/** The joins every stage query is written over, on a select from `offer`. */
function withStageJoins<T extends PgSelect>(query: T) {
  return (
    query
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
      // The stages hang off the campaign that issued the offer.
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      // LEFT: only the invite reads it, and the other stages must not depend on
      // a programme existing. `campaign_referral_uq` allows one, so no fan-out.
      .leftJoin(referralCampaign, referralJoin())
  );
}

/**
 * One page of offers owed this stage now on a channel that is `open`, oldest
 * first on the stage's clock. Settling a row is what takes it out of the next
 * page, which is what makes a drain terminate.
 */
export async function dueFor(
  kind: ScheduledKind,
  now: Date,
  open: OpenChannels,
  page = SEQUENCE_PAGE
) {
  const stage = STAGES[kind];
  const { from, to } = stage.window(now);
  const rows = await withStageJoins(
    db
      .select({
        offer,
        // One correlated subquery rather than a join, which would fan the page out.
        items: offerItemsJson(),
        customer,
        restaurant,
        ...owedColumns(stage.knob, notSent(kind)),
        programmeId: referralCampaign.id,
        reward: rewardDescription,
        cap: programmeRewardCap()
      })
      .from(offer)
      .$dynamic()
  )
    .where(
      and(
        stageWhere(kind),
        between(stage.clock, from, to),
        stage.sendable?.(now),
        owedOn(stage.knob, notSent(kind), open)
      )
    )
    .orderBy(asc(stage.clock))
    .limit(page);
  return rows.map((row) => ({ ...row, items: parseItems(row.items) }));
}

export type StageRow = Awaited<ReturnType<typeof dueFor>>[number];

/**
 * How far below a window's lower bound `countAgedOut` looks. Three hours
 * rather than the hour between ticks: cron triggers run early or late, and
 * an overlapping band reports a rate instead of missing or double-counting.
 */
export const AGE_OUT_BAND_HOURS = 3;
export const AGE_OUT_BAND_MS = AGE_OUT_BAND_HOURS * HOUR_MS;

/**
 * Offers that left this stage's window still owed it. An aged-out offer has no
 * `message` row at all, so it appears in no summary and no retry worklist; this
 * count is the only place it shows. The selection's own predicates, with only
 * the date range moved, and none of what a pass learned: a throttle drops a
 * channel from a selection, which is wrong for counting loss. Read it as a
 * rate, not a total: the band overlaps consecutive runs.
 */
export async function countAgedOut(
  kind: ScheduledKind,
  now = new Date(),
  bandMs = AGE_OUT_BAND_MS
): Promise<number> {
  const stage = STAGES[kind];
  const { from } = stage.window(now);
  const [{ n }] = await withStageJoins(db.select({ n: count() }).from(offer).$dynamic()).where(
    and(
      stageWhere(kind),
      between(stage.clock, new Date(from.getTime() - bandMs), from),
      owedOn(stage.knob, notSent(kind), configuredChannels())
    )
  );
  return n;
}

/**
 * Guests inside this stage's window now who are owed its text and would get it
 * on the next pass if the stage texted: what switching its texts on reaches,
 * beyond guests from here on. Scoped to one restaurant, and to the automation
 * whose switch it is where the stage follows several.
 */
export async function countOwedTexts(
  kind: ScheduledKind,
  scope: { restaurantId: string; campaignId?: string },
  now = new Date()
): Promise<number> {
  const stage = STAGES[kind];
  const { from, to } = stage.window(now);
  const [{ n }] = await withStageJoins(db.select({ n: count() }).from(offer).$dynamic()).where(
    and(
      eq(offer.restaurantId, scope.restaurantId),
      scope.campaignId ? eq(offer.campaignId, scope.campaignId) : undefined,
      stageWhere(kind),
      between(stage.clock, from, to),
      smsEligible(),
      notSent(kind)('sms')
    )
  );
  return n;
}
