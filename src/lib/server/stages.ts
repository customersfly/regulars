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
  notInArray,
  or,
  sql,
  type SQL
} from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import { isEmailConfigured } from './email/resend';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import { firstActiveOfferText } from './automations';
import type { Channel, ScheduledKind } from './ledger';
import type { Message } from './messages';
import { giftsToShow, offerItemsJson, parseItems } from './offer-items';
import { freshPass, type Pass } from './pass';
import { REFERRAL_DEFAULTS } from './referrals';
import {
  canRequestReview,
  emailEligible,
  engaged,
  engagedAt,
  inReferralProgramme,
  inReferralProgrammeRow,
  referralCampaign,
  referralJoin,
  smsEligible,
  unengaged
} from './sending';
import { isSmsConfigured } from './sms/twilio';

/**
 * The follow-up stages of the message sequence, each described once: which
 * campaigns' offers it follows, its window, what else it needs, which switch
 * sends it by text and what it says. The hourly job's selection, its age-out
 * count and the campaigns page's "who would this switch text?" are all
 * derived from these records, so none of them can drift from the others.
 * See docs/decisions.md, "Each follow-up stage has its own channel column".
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Page size per stage, per pass. The pass's budget bounds the run. */
export const SEQUENCE_PAGE = 15;

/**
 * The restaurant's local hours a referral invite may go out in, [from, to). It
 * follows a meal by an hour, so without this a late dinner is a text at
 * midnight. Held, not dropped: the window is a day deep and the night twelve
 * hours, so the guest is picked up by the first pass of the next morning.
 */
export const INVITE_HOURS = { from: 9, to: 21 } as const;

/**
 * Plain UTC, no timezone conversion: each window is anchored to something the
 * guest did at a local hour. Bounded below as well as above, or the first run
 * after downtime would mail every unclicked offer ever issued; an offer past
 * the lower bound never gets that stage. See docs/decisions.md, "The reminder
 * window is three days wide".
 */
export function windows(now: Date) {
  return {
    reminderFrom: new Date(now.getTime() - 7 * DAY_MS),
    reminderTo: new Date(now.getTime() - 4 * DAY_MS),
    reviewFrom: new Date(now.getTime() - 3 * DAY_MS),
    reviewTo: new Date(now.getTime() - 1 * DAY_MS),
    // The invite goes while the visit is fresh: from an hour after it, which on
    // an hourly job is one to two. It closes where the review request opens, so
    // one pass never owes a guest both. See docs/decisions.md, "The referral
    // invite ends where the review request begins".
    referralFrom: new Date(now.getTime() - 1 * DAY_MS),
    referralTo: new Date(now.getTime() - 1 * HOUR_MS)
  };
}

/**
 * Which campaigns' offers each stage follows up on. Derived from the records
 * below; exported for the pages that say which stages an automation has.
 */
export const STAGE_CAMPAIGN_TYPES = {
  // A reward nobody has used is reminded of like any other gift.
  reminder: ['welcome', 'birthday', 'referral'],
  'review-request': ['welcome'],
  'referral-invite': ['welcome']
} as const satisfies Record<ScheduledKind, readonly string[]>;

/** Whether a stage follows offers issued by campaigns of this type. */
export function stageFollows(kind: ScheduledKind, type: string): boolean {
  return (STAGE_CAMPAIGN_TYPES[kind] as readonly string[]).includes(type);
}

/** The reward a guest is promised: the programme's first active offer, as the owner's page reads it. */
const rewardDescription = () => firstActiveOfferText(referralCampaign.id);

/** Whether it is daytime at the restaurant (`INVITE_HOURS`), as SQL. Needs `restaurant` joined. */
function inviteHours(now: Date) {
  // An ISO string, not the Date: a raw `sql` parameter has no column to encode it.
  const hour = sql`extract(hour from (${now.toISOString()}::timestamptz at time zone ${restaurant.timezone}))`;
  return sql<boolean>`(${hour} >= ${INVITE_HOURS.from} and ${hour} < ${INVITE_HOURS.to})`;
}

/** `lower < clock <= upper`, on either a column or an expression. */
const between = (clock: SQL, lower: Date, upper: Date) => and(gt(clock, lower), lte(clock, upper));

interface StageRecord {
  kind: ScheduledKind;
  /** The column its text switch moves. The invite's is the programme's own, shared with the reward. */
  knob: SQL;
  /** The clock its window runs on, which is also the page's order. */
  clock: () => SQL;
  /** Whether the guest has done what the stage follows: nothing yet, or used their gift. */
  engagement: () => SQL | undefined;
  /** The window at `now`, on the stage's clock. */
  window: (now: Date) => { from: Date; to: Date };
  /** What else the stage needs to apply at all, as SQL. */
  applies: () => SQL | undefined;
  /** When a pass may send, beyond who is inside the window. */
  sendable?: (now: Date) => SQL;
  /** `applies`, re-checked off a selected row: any of it can change before the send. */
  stillApplies: (row: StageRow) => boolean;
  /** What the stage says to the guest. */
  message: (row: StageRow) => Message;
  /** The campaign the send is ledgered under: the offer's own, except the invite's. */
  ledgeredUnder: (row: StageRow) => string;
}

const always = () => true;

export const STAGES: Record<ScheduledKind, StageRecord> = {
  /** Four to seven days after issue, while the gift is still unused. */
  reminder: {
    kind: 'reminder',
    knob: sql`${campaign.reminderChannels}`,
    clock: () => sql`${offer.issuedAt}`,
    engagement: unengaged,
    window: (now) => {
      const w = windows(now);
      return { from: w.reminderFrom, to: w.reminderTo };
    },
    applies: () => undefined,
    stillApplies: always,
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
    kind: 'review-request',
    knob: sql`${campaign.reviewChannels}`,
    clock: engagedAt,
    engagement: engaged,
    window: (now) => {
      const w = windows(now);
      return { from: w.reviewFrom, to: w.reviewTo };
    },
    applies: () => isNotNull(restaurant.googleReviewUrl),
    stillApplies: (row) => canRequestReview(row.restaurant),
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
    kind: 'referral-invite',
    knob: sql`${referralCampaign.channels}`,
    clock: engagedAt,
    engagement: engaged,
    window: (now) => {
      const w = windows(now);
      return { from: w.referralFrom, to: w.referralTo };
    },
    applies: () => and(inReferralProgramme(), isNotNull(rewardDescription())),
    // The hours say when this pass may send, not who is inside the window.
    sendable: inviteHours,
    stillApplies: (row) =>
      inReferralProgrammeRow({ status: row.programmeStatus ?? '' }, row.customer),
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

/** No row for this stage on this channel yet, in any state. */
function noRowOn(kind: ScheduledKind, channel: Channel) {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(
        and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, channel))
      )
  );
}

/**
 * Offers still owed this stage on some channel its switch sends it on, and
 * that this pass could actually send. Without it the age-ordered page is spent
 * on already-settled rows; settling a row is what takes it out of the next
 * page, which is what makes a drain terminate. "Some channel", not all: an
 * offer whose email went out is still owed its text. An arm this pass cannot
 * send (no provider, throttled, the restaurant's texts spent) is dropped, or
 * its rows win every page and hold it against everything behind them.
 * Uses `message_offer_kind_idx` on (offerId, kind).
 */
function stillOwed(stage: StageRecord, pass: Pass) {
  const arms = [
    // 'sms' is a legal value of the column, so the email arm consults the knob too.
    isEmailConfigured() && !pass.emailThrottled
      ? and(inArray(stage.knob, ['email', 'both']), emailEligible(), noRowOn(stage.kind, 'email'))
      : undefined,
    isSmsConfigured() && !pass.smsThrottled
      ? and(
          inArray(stage.knob, ['sms', 'both']),
          smsEligible(),
          noRowOn(stage.kind, 'sms'),
          pass.smsExhausted.size > 0 ? notInArray(restaurant.id, [...pass.smsExhausted]) : undefined
        )
      : undefined
  ].filter(Boolean);
  // No arm at all is nothing owed, not everything.
  if (arms.length === 0) return sql`false`;
  return arms.length > 1 ? or(...arms) : arms[0];
}

/**
 * What every question about a stage shares: the campaigns it follows, the
 * engagement it follows, what it needs to apply, and restaurants that send at
 * all. Demo restaurants are excluded: the demo never sends follow-ups. Needs
 * `stageFrom`'s joins.
 */
function stageWhere(stage: StageRecord) {
  return and(
    inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES[stage.kind]]),
    stage.engagement(),
    stage.applies(),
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

const stageColumns = (stage: StageRecord) => ({
  offer,
  // One correlated subquery rather than a join, which would fan the page out.
  items: offerItemsJson(),
  customer,
  restaurant,
  // The switch's column. Non-null wherever `applies` holds.
  stageChannels: sql<string>`${stage.knob}`,
  programmeId: referralCampaign.id,
  programmeStatus: referralCampaign.status,
  reward: rewardDescription(),
  cap: sql<number>`coalesce(${referralCampaign.rewardCap}, ${REFERRAL_DEFAULTS.cap})`
});

/**
 * One page of offers owed this stage now, oldest first on the stage's clock. A
 * `failed` row is a claim and keeps its offer off every page by design: that
 * guest belongs to the admin retry worklist.
 */
export async function dueFor(kind: ScheduledKind, now: Date, pass: Pass, limit = SEQUENCE_PAGE) {
  const stage = STAGES[kind];
  const { from, to } = stage.window(now);
  const rows = await withStageJoins(db.select(stageColumns(stage)).from(offer).$dynamic())
    .where(
      and(
        stageWhere(stage),
        between(stage.clock(), from, to),
        stage.sendable?.(now),
        stillOwed(stage, pass)
      )
    )
    .orderBy(asc(stage.clock()))
    .limit(limit);
  return rows.map((row) => ({ ...row, items: parseItems(row.items) }));
}

export type StageRow = Awaited<ReturnType<typeof dueFor>>[number];

/**
 * How far below a window's lower bound `countAgedOut` looks. Three hours
 * rather than the hour between ticks: cron triggers run early or late, and
 * an overlapping band reports a rate instead of missing or double-counting.
 */
export const AGE_OUT_BAND_MS = 3 * HOUR_MS;

/**
 * Offers that left this stage's window still owed it. An aged-out offer has no
 * `message` row at all, so it appears in no summary and no retry worklist; this
 * count is the only place it shows. The selection's own predicates, with only
 * the date range moved. Read it as a rate, not a total: the band overlaps
 * consecutive runs.
 */
export async function countAgedOut(
  kind: ScheduledKind,
  now = new Date(),
  bandMs = AGE_OUT_BAND_MS
): Promise<number> {
  const stage = STAGES[kind];
  const { from } = stage.window(now);
  const [row] = await withStageJoins(db.select({ n: count() }).from(offer).$dynamic()).where(
    and(
      stageWhere(stage),
      between(stage.clock(), new Date(from.getTime() - bandMs), from),
      // A pristine pass: a throttle drops an arm, which is right for selecting
      // work and wrong for counting loss.
      stillOwed(stage, freshPass())
    )
  );
  return row?.n ?? 0;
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
  const [row] = await withStageJoins(db.select({ n: count() }).from(offer).$dynamic()).where(
    and(
      eq(offer.restaurantId, scope.restaurantId),
      scope.campaignId ? eq(offer.campaignId, scope.campaignId) : undefined,
      stageWhere(stage),
      between(stage.clock(), from, to),
      smsEligible(),
      noRowOn(kind, 'sms')
    )
  );
  return row?.n ?? 0;
}
