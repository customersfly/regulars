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
  sql
} from 'drizzle-orm';
import { db } from './db';
import { campaign, customer, message, offer, offerTemplate, restaurant } from './db/schema';
import { deliver, Pacer, scheduledLedger, sendBudget, type LegOutcome } from './delivery';
import { isEmailConfigured, type EmailMessage } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { logoUrl } from './logos';
import type { ScheduledKind } from './ledger';
import { giftsToShow, offerItemsJson, parseItems } from './offer-items';
import { smsOfferText } from '$lib/offer-text';
import {
  referralInviteEmailFor,
  referralInviteSmsFor,
  type ReferralInviteContext
} from './referral-messages';
import { emptyRewards, runReferralRewards, type RewardSummary } from './referral-rewards';
import { REFERRAL_DEFAULTS } from './referrals';
import {
  reviewRequestEmailFor,
  reviewRequestSmsFor,
  type ReviewRequestContext
} from './review-request';
import {
  canEmail,
  canRequestReview,
  canSms,
  emailEligible,
  engaged,
  engagedAt,
  inReferralProgramme,
  inReferralProgrammeRow,
  offerBlocksSend,
  referralCampaign,
  referralJoin,
  sendsEmail,
  sendsSms,
  smsEligible,
  unengaged
} from './sending';
import { reminderSms } from './sms/templates/reminder';
import { isSmsConfigured, type SmsMessage } from './sms/twilio';

/**
 * The later stages of the message sequence, run hourly: the reminder (offer
 * issued, gift still unused), the referral invite (an hour or more after the
 * guest's first engagement, for guests who joined at the restaurant) and the
 * review request (a day or more after it). Referral rewards ride the same run (`referral-rewards.ts`). The
 * welcome send lives in the signup action.
 * Each stage drains its window across passes (`drainStage`) rather than
 * sending one fixed batch.
 */

/** Page size per kind, per pass, not per run. `SEQUENCE_BUDGET` bounds the run. */
export const SEQUENCE_PAGE = 15;

/**
 * Far below Resend's 10 rps on purpose: the sequence shares the account with
 * the broadcast drain, and a 429 ends the pass's email.
 */
export const GAP_MS = 500;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * The restaurant's local hours a referral invite may go out in, [from, to). It
 * follows a meal by an hour, so without this a late dinner is a text at
 * midnight. Held, not dropped: the window is a day deep and the night twelve
 * hours, so the guest is picked up by the first pass of the next morning.
 */
export const INVITE_HOURS = { from: 9, to: 21 } as const;

/**
 * Wall-clock stop for every stage together. The sum with the review refresh
 * is written out in `api/cron/messages/+server.ts`; raise this without
 * redoing it there and the ceiling stops meaning anything.
 */
export const SEQUENCE_DEADLINE_MS = 60_000;

/**
 * What one run may spend, in cost units shared by every stage: an email leg
 * costs 1, a text 2 (two budget upserts on top). Sized to bite just before the
 * clock: 168 units is 56 both-channel guests, 56 paced pairs of legs in
 * `SEQUENCE_DEADLINE_MS`.
 */
export const SEQUENCE_BUDGET = 168;

/**
 * A leg is charged after it runs; affordability is decided on its worst case,
 * or the budget is not a ceiling.
 */
const UNIT_EMAIL = 1;
const UNIT_SMS = 2;

/**
 * The share of a run the review stage may not take, applied to both units and
 * time: reserving one is reserving neither, since an email-only run spends the
 * clock long before the budget.
 */
const REMINDER_RESERVE = 0.25;

/**
 * The most of a run the rewards may take, first in line. An earned promise,
 * and low volume: one per friend who came in.
 */
const REWARD_SHARE = 0.25;

/**
 * The share the invites must leave the two stages behind them. The invite
 * took the review request's old slot, so it inherits most of its room.
 */
const INVITE_RESERVE = 0.4;

/** What a run may still spend, and when it must stop regardless. */
export interface Budget {
  units: number;
  deadline: number;
}

/** Where one stage has to hand over, in both currencies. */
export interface StageLimit {
  /** Units this stage may not touch. */
  floor: number;
  /** Wall clock at which it must stop, whatever it has left to spend. */
  until: number;
}

export interface RunSummary {
  /**
   * Rows selected, summed over passes; a row a pass could not progress is
   * selected and counted again. `claimed` counts each row once.
   */
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  /** Texts, counted apart from emails. */
  sentSms: number;
  failedSms: number;
  /** Claimed, then found ineligible before the send (`stillEligible`). */
  skipped: number;
  /** Rows abandoned because something threw. The rest of the run continues. */
  errors: number;
  /** The stage ended with work left: budget, deadline, or a page it could not progress. */
  stopped: boolean;
  /**
   * The provider refused on its own rate limit. `stopped` cannot report this:
   * a throttled run stops selecting SMS-owed rows, so the stage finishes clean
   * while those guests are still owed a text.
   */
  throttled: boolean;
  /**
   * Offers that left this stage's window still owed it (`countAgedOut`).
   * `null` means the count itself failed, not zero.
   */
  agedOut: number | null;
}

const empty = (): RunSummary => ({
  due: 0,
  claimed: 0,
  sent: 0,
  failed: 0,
  sentSms: 0,
  failedSms: 0,
  skipped: 0,
  errors: 0,
  stopped: false,
  throttled: false,
  agedOut: 0
});

/** No row for this stage on this channel yet, in any state. */
function noRowOn(kind: ScheduledKind, channel: 'email' | 'sms') {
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
 * Offers still owed this stage on some channel the campaign sends it on.
 * Without it the age-ordered page is spent on already-sent rows that
 * `claimMessage` rejects; settling a row is what takes it out of the next
 * page, which is what makes `drainStage` terminate. "Some channel", not all:
 * an offer whose email went out is still owed its text.
 * Uses `message_offer_kind_idx` on (offerId, kind).
 */
function stillOwed(kind: ScheduledKind, pass: PassState) {
  // The invite's switch is the referral campaign's own: one column for the
  // invite and the reward it promises. Null where the join missed, which owes nothing.
  const knob = {
    reminder: campaign.reminderChannels,
    'review-request': campaign.reviewChannels,
    'referral-invite': referralCampaign.channels
  }[kind];
  const arms = [
    // Each arm only where a message could actually go out: an owed row this run
    // will not attempt wins the age-ordered page every pass and holds it against
    // everything behind it, including mail to other restaurants. 'sms' is a
    // legal value of the column, so the email arm consults the knob too.
    isEmailConfigured() && !pass.emailThrottled
      ? and(inArray(knob, ['email', 'both']), emailEligible(), noRowOn(kind, 'email'))
      : undefined,
    isSmsConfigured() && !pass.smsThrottled
      ? and(
          inArray(knob, ['sms', 'both']),
          smsEligible(),
          noRowOn(kind, 'sms'),
          // Spent its day's texts. Same argument, one restaurant at a time.
          pass.smsExhausted.size > 0 ? notInArray(restaurant.id, [...pass.smsExhausted]) : undefined
        )
      : undefined
  ].filter(Boolean);
  // No arm at all is nothing owed, not everything.
  if (arms.length === 0) return sql`false`;
  return arms.length > 1 ? or(...arms) : arms[0];
}

/**
 * Plain UTC, no timezone conversion: each window is anchored to something the
 * guest did at a local hour. Bounded below as well as above, or the first run
 * after downtime would mail every unclicked offer ever issued; an offer past
 * the lower bound never gets that stage. Exported because the campaigns page
 * answers "who does this switch text?" with the same window this job selects
 * on. See docs/decisions.md, "The reminder window is three days wide".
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

/** Whether it is daytime at the restaurant (`INVITE_HOURS`), as SQL. Needs `restaurant` joined. */
function inviteHours(now: Date) {
  // An ISO string, not the Date: a raw `sql` parameter has no column to encode it.
  const hour = sql`extract(hour from (${now.toISOString()}::timestamptz at time zone ${restaurant.timezone}))`;
  return sql<boolean>`(${hour} >= ${INVITE_HOURS.from} and ${hour} < ${INVITE_HOURS.to})`;
}

/**
 * Which campaigns' offers each stage follows up on. One constant so the due
 * selections and the age-out count cannot drift. See docs/decisions.md,
 * "Each follow-up stage has its own channel column".
 */
export const STAGE_CAMPAIGN_TYPES = {
  // A reward nobody has used is reminded of like any other gift.
  reminder: ['welcome', 'birthday', 'referral'],
  'review-request': ['welcome'],
  'referral-invite': ['welcome']
} as const;

/** Whether a stage follows offers issued by campaigns of this type. */
export function stageFollows(kind: keyof typeof STAGE_CAMPAIGN_TYPES, type: string): boolean {
  return (STAGE_CAMPAIGN_TYPES[kind] as readonly string[]).includes(type);
}

/**
 * Offers issued four to seven days ago whose guest still has not used their
 * gift. Demo restaurants are excluded: the demo never sends follow-ups.
 */
async function dueReminders(now: Date, pass: PassState) {
  const { reminderFrom, reminderTo } = windows(now);
  const rows = await db
    .select({
      offer,
      // One correlated subquery rather than a join, which would fan the page out.
      items: offerItemsJson(),
      customer,
      restaurant,
      stageChannels: campaign.reminderChannels,
      campaignType: campaign.type
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    // The stages hang off the campaign that issued the offer.
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES.reminder]),
        unengaged(),
        gt(offer.issuedAt, reminderFrom),
        lte(offer.issuedAt, reminderTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed('reminder', pass)
      )
    )
    .orderBy(asc(offer.issuedAt))
    .limit(SEQUENCE_PAGE);
  return rows.map((row) => ({ ...row, items: parseItems(row.items) }));
}

/** The reward a guest is promised: the programme's first active offer, as the owner's page reads it. */
function rewardDescription() {
  return sql<string | null>`(select t."description" from ${offerTemplate} t
    where t."campaign_id" = ${referralCampaign.id} and t."retired_at" is null
    order by t."position", t."created_at" limit 1)`;
}

/**
 * Who is inside the referral invite's window, before "still owed" and the
 * restaurant's own state. Exported because the campaigns page answers "who does
 * this switch text?" with the predicate this job selects on. Needs `customer`,
 * `restaurant` and `referralCampaign` joined. No review link is asked for: a
 * restaurant without one still has friends to invite.
 */
export function inviteDueWhere(now: Date) {
  const { referralFrom, referralTo } = windows(now);
  return and(
    engaged(),
    gt(engagedAt(), referralFrom),
    lte(engagedAt(), referralTo),
    inReferralProgramme(),
    isNotNull(rewardDescription())
  );
}

/** The review request's counterpart to `inviteDueWhere`. The same for every guest, invited or not. */
export function reviewDueWhere(now: Date) {
  const { reviewFrom, reviewTo } = windows(now);
  return and(engaged(), gt(engagedAt(), reviewFrom), lte(engagedAt(), reviewTo));
}

/**
 * Engagements from an hour to a day ago, by guests who joined at the
 * restaurant, whose referral invite never got written, at restaurants where it
 * is daytime. The hours are here and not in `inviteDueWhere`: they say when
 * this pass may send, not who is inside the window. The row carries the
 * referral campaign beside the welcome one: the invite is claimed under it, so
 * its figures and its off switch are the programme's.
 */
async function dueReferralInvites(now: Date, pass: PassState) {
  const rows = await db
    .select({
      offer,
      items: offerItemsJson(),
      customer,
      restaurant,
      stageChannels: referralCampaign.channels,
      campaignType: campaign.type,
      claimCampaignId: referralCampaign.id,
      referralStatus: referralCampaign.status,
      reward: rewardDescription(),
      cap: sql<number>`coalesce(${referralCampaign.rewardCap}, ${REFERRAL_DEFAULTS.cap})`
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .innerJoin(referralCampaign, referralJoin())
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES['referral-invite']]),
        inviteDueWhere(now),
        inviteHours(now),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed('referral-invite', pass)
      )
    )
    .orderBy(asc(engagedAt()))
    .limit(SEQUENCE_PAGE);
  return rows.map((row) => ({ ...row, items: parseItems(row.items) }));
}

/**
 * Engagements from one to three days ago whose review request never got
 * written. Anchored on the earlier of the click and the redemption
 * (`engagedAt`), so a guest who did both is asked once. A `failed` row is a
 * claim and blocks this query by design: that guest belongs to the admin
 * retry worklist.
 */
async function dueReviewRequests(now: Date, pass: PassState) {
  const rows = await db
    .select({
      offer,
      items: offerItemsJson(),
      customer,
      restaurant,
      stageChannels: campaign.reviewChannels,
      campaignType: campaign.type
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES['review-request']]),
        reviewDueWhere(now),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googleReviewUrl),
        stillOwed('review-request', pass)
      )
    )
    .orderBy(asc(engagedAt()))
    .limit(SEQUENCE_PAGE);
  return rows.map((row) => ({ ...row, items: parseItems(row.items) }));
}

/**
 * How far below a window's lower bound `countAgedOut` looks. Three hours
 * rather than the hour between ticks: cron triggers run early or late, and
 * an overlapping band reports a rate instead of missing or double-counting.
 */
export const AGE_OUT_BAND_MS = 3 * 3_600_000;

/**
 * Offers that left this stage's window still owed it. An aged-out offer has
 * no `message` row at all, so it appears in no summary and no retry worklist;
 * this count is the only place it shows. Counted with the sender's own
 * predicates, only the date range moved. Read it as a rate, not a total: the
 * band overlaps consecutive runs.
 */
export async function countAgedOut(
  kind: ScheduledKind,
  now = new Date(),
  bandMs = AGE_OUT_BAND_MS
): Promise<number> {
  const { reminderFrom, reviewFrom, referralFrom } = windows(now);
  const reminders = kind === 'reminder';
  /** The band just below one of a window's lower bounds, on the engagement clock. */
  const engagedBelow = (bound: Date) =>
    and(gt(engagedAt(), new Date(bound.getTime() - bandMs)), lte(engagedAt(), bound));
  // A whole predicate per branch: a column and an SQL expression are different
  // types to drizzle's `gt`, and a union satisfies neither overload.
  const inBand = {
    reminder: and(
      gt(offer.issuedAt, new Date(reminderFrom.getTime() - bandMs)),
      lte(offer.issuedAt, reminderFrom)
    ),
    'review-request': engagedBelow(reviewFrom),
    'referral-invite': and(
      engagedBelow(referralFrom),
      inReferralProgramme(),
      isNotNull(rewardDescription())
    )
  }[kind];

  // A pristine pass state, not the run's: `stillOwed` drops an arm once
  // throttled, which is right for selecting work and wrong for counting loss.
  const pass = freshPass();

  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    // LEFT: only the invite reads it, and the other stages must not depend on a programme existing.
    .leftJoin(referralCampaign, referralJoin())
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES[kind]]),
        reminders ? unengaged() : engaged(),
        kind === 'review-request' ? isNotNull(restaurant.googleReviewUrl) : undefined,
        inBand,
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed(kind, pass)
      )
    );

  return row?.n ?? 0;
}

type Row = Awaited<ReturnType<typeof dueReminders>>[number];
type InviteRow = Awaited<ReturnType<typeof dueReferralInvites>>[number];

/** A selected invite row in the shape the referral invite templates are built from. */
function inviteContext(row: InviteRow, origin: string): ReferralInviteContext {
  return {
    restaurantName: row.restaurant.name,
    name: row.customer.name,
    referralCode: row.customer.referralCode,
    // Non-null by `inviteDueWhere`.
    reward: row.reward!,
    cap: row.cap,
    unsubscribeToken: row.customer.unsubscribeToken,
    contactEmail: row.restaurant.contactEmail,
    postalAddress: row.restaurant.address,
    slug: row.restaurant.slug,
    logoKey: row.restaurant.logoKey,
    accent: row.restaurant.accent,
    origin
  };
}

/**
 * A selected row in the shape the review-request templates are built from.
 * The non-null assertion is `canRequestReview`'s, which every caller runs first.
 */
function reviewContext(row: Row, origin: string): ReviewRequestContext {
  return {
    restaurantName: row.restaurant.name,
    name: row.customer.name,
    googleReviewUrl: row.restaurant.googleReviewUrl!,
    unsubscribeToken: row.customer.unsubscribeToken,
    offerToken: row.offer.token,
    contactEmail: row.restaurant.contactEmail,
    postalAddress: row.restaurant.address,
    slug: row.restaurant.slug,
    logoKey: row.restaurant.logoKey,
    accent: row.restaurant.accent,
    origin
  };
}

/**
 * Whether the offer still deserves this stage, read fresh: a guest can engage
 * between the select and this row's send.
 */
async function stillEligible(offerId: string, kind: ScheduledKind) {
  const [fresh] = await db
    .select({ clickedAt: offer.clickedAt, redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  if (!fresh) return false;
  // The rule lives in sending.ts, shared with the admin retry path.
  return offerBlocksSend(kind, fresh) === null;
}

/**
 * What one pass has learned about its providers. `smsExhausted` is per
 * restaurant; the throttles are provider-wide.
 */
export interface PassState {
  smsExhausted: Set<string>;
  smsThrottled: boolean;
  emailThrottled: boolean;
}

export const freshPass = (): PassState => ({
  smsExhausted: new Set(),
  smsThrottled: false,
  emailThrottled: false
});

/** Counts one leg's outcome into its stage's summary and the pass's provider state. */
function tally(
  summary: RunSummary,
  pass: PassState,
  channel: 'email' | 'sms',
  restaurantId: string,
  outcome: LegOutcome
) {
  if (outcome.status !== 'lost-claim' && outcome.status !== 'no-budget') summary.claimed++;
  switch (outcome.status) {
    case 'sent':
      if (channel === 'email') summary.sent++;
      else summary.sentSms++;
      return;
    case 'failed':
      if (channel === 'email') summary.failed++;
      else summary.failedSms++;
      return;
    case 'skipped':
      summary.skipped++;
      return;
    case 'unsent':
      // The claim went back, so the row stays owed; the pass stops asking.
      if (outcome.reason === 'throttled') {
        summary.throttled = true;
        if (channel === 'email') pass.emailThrottled = true;
        else pass.smsThrottled = true;
      }
      return;
    case 'no-budget':
      pass.smsExhausted.add(restaurantId);
      return;
  }
}

/** Where one row's legs are ledgered, and how each is re-checked and paced. */
interface LegContext<R extends Row> {
  row: R;
  kind: ScheduledKind;
  summary: RunSummary;
  pass: PassState;
  pacer: Pacer;
  /** The campaign the row is ledgered under: the offer's own, except the invite's. */
  claimCampaignId?: string;
}

function ledgerFor<R extends Row>(ctx: LegContext<R>, channel: 'email' | 'sms') {
  return scheduledLedger({
    channel,
    kind: ctx.kind,
    restaurantId: ctx.row.restaurant.id,
    customerId: ctx.row.customer.id,
    campaignId: ctx.claimCampaignId ?? ctx.row.offer.campaignId,
    offerId: ctx.row.offer.id
  });
}

/** One row's email, and what it cost the run. */
async function emailLeg<R extends Row>(ctx: LegContext<R>, render: () => EmailMessage) {
  const { row, summary, pass } = ctx;
  // Recorded per stage as well as per run, or a stage inheriting the flag
  // would finish looking untroubled.
  if (pass.emailThrottled) {
    summary.throttled = true;
    return 0;
  }
  if (!isEmailConfigured()) return 0;
  const outcome = await deliver({
    channel: 'email',
    to: row.customer.email,
    render,
    ledger: ledgerFor(ctx, 'email'),
    recheck: () => stillEligible(row.offer.id, ctx.kind),
    pacer: ctx.pacer
  });
  tally(summary, pass, 'email', row.restaurant.id, outcome);
  return outcome.status === 'lost-claim' ? 0 : UNIT_EMAIL;
}

/** The same stage by text. */
async function smsLeg<R extends Row>(ctx: LegContext<R>, render: () => SmsMessage) {
  const { row, summary, pass } = ctx;
  if (pass.smsThrottled) {
    summary.throttled = true;
    return 0;
  }
  if (pass.smsExhausted.has(row.restaurant.id)) return 0;
  if (!canSms(row.restaurant, row.customer)) return 0;
  // Before the budget, so an environment with no Twilio secrets cannot spend
  // a restaurant's daily texts proving it cannot text.
  if (!isSmsConfigured()) return 0;
  const outcome = await deliver({
    channel: 'sms',
    phone: row.customer.phone,
    customerId: row.customer.id,
    budget: sendBudget(row.restaurant.id),
    render,
    ledger: ledgerFor(ctx, 'sms'),
    recheck: () => stillEligible(row.offer.id, ctx.kind),
    pacer: ctx.pacer
  });
  tally(summary, pass, 'sms', row.restaurant.id, outcome);
  if (outcome.status === 'no-budget') return 0;
  // A claim and a settle, and none of the budget upserts.
  if (outcome.status === 'skipped' && outcome.reason === 'unusable-number') return UNIT_EMAIL;
  return UNIT_SMS;
}

/**
 * Runs one row's delivery, keeping a failure to that row; it goes unclaimed
 * and the next run picks it up. A throw is charged a unit, or a fault that
 * throws for every row would re-select the same page until the deadline.
 */
async function attempt(summary: RunSummary, run: () => Promise<number>): Promise<number> {
  try {
    return await run();
  } catch (e) {
    summary.errors++;
    console.error(`sequence: row failed: ${e instanceof Error ? e.message : e}`);
    return 1;
  }
}

/** One channel's attempt at one row, and the most it can cost. */
interface StageLeg {
  max: number;
  run: () => Promise<number>;
}

/**
 * Runs one row's legs in order, charging the budget as it goes. Returns whether it got through all of them.
 * Affordability is checked per leg against its worst case; stopping between
 * legs costs nothing, since an unclaimed text is still owed.
 */
async function runLegs(
  summary: RunSummary,
  budget: Budget,
  limit: StageLimit,
  pacer: Pacer,
  legs: StageLeg[]
): Promise<boolean> {
  for (const leg of legs) {
    // Against the pacer's next slot, not the clock: a leg that must wait past
    // the limit would start its send after the stage handed over.
    if (budget.units - limit.floor < leg.max || pacer.readyAt() >= limit.until) return false;
    budget.units -= await attempt(summary, leg.run);
  }
  return true;
}

/** How much a pass has learned that narrows `stillOwed`; it only ever grows. */
const learned = (pass: PassState) =>
  pass.smsExhausted.size + Number(pass.smsThrottled) + Number(pass.emailThrottled);

/**
 * One stage, drained page by page until the window is empty or the run runs
 * out. Each pass sees strictly less than the last (`claimMessage` refuses a
 * stage with any row, `stillOwed` drops settled rows); the stops below add
 * the guarantee that every pass moves, or a page that cannot progress is
 * re-queried until the deadline.
 */
async function drainStage<R extends Row>(
  budget: Budget,
  summary: RunSummary,
  pass: PassState,
  due: () => Promise<R[]>,
  processRow: (row: R) => Promise<boolean>,
  /** Where to hand over. Defaults to the whole run, the last stage's share. */
  limit: StageLimit = { floor: 0, until: budget.deadline }
): Promise<void> {
  for (;;) {
    if (budget.units <= limit.floor || Date.now() >= limit.until) {
      summary.stopped = true;
      return;
    }

    const rows = await due();
    summary.due += rows.length;
    if (rows.length === 0) return;

    const claimedBefore = summary.claimed;
    const learnedBefore = learned(pass);
    for (const row of rows) {
      if (budget.units <= limit.floor || Date.now() >= limit.until) {
        summary.stopped = true;
        return;
      }
      // False only when the row ran out of room.
      if (!(await processRow(row))) {
        summary.stopped = true;
        return;
      }
    }

    // A short page is the window's tail.
    if (rows.length < SEQUENCE_PAGE) return;

    // A page that claimed nothing still moves the run on if it narrowed the
    // query: a throttle drops its channel's arm, an exhausted restaurant drops
    // its rows. Every such fact is monotonic, so the loop stays bounded.
    const narrowed = learned(pass) !== learnedBefore;

    // Nothing claimed off a full page and nothing learned: the next page would
    // be the same rows. Deliberately the only thing that ends a full page; a
    // throttle is not, since the flag is per run and stopping on it let one
    // restaurant's 429 end the email drain for every restaurant.
    if (summary.claimed === claimedBefore && !narrowed) {
      summary.stopped = true;
      return;
    }
  }
}

/**
 * Runs every stage. `origin` builds the links in the mail, so it must be the
 * public origin, not the cron caller's request. `opts` exists for the tests.
 */
export async function runSequence(
  origin: string,
  now = new Date(),
  opts: { deadlineMs?: number; budgetUnits?: number } = {}
): Promise<{
  reminders: RunSummary;
  reviewRequests: RunSummary;
  referralInvites: RunSummary;
  rewards: RewardSummary;
}> {
  const reminders = empty();
  const reviewRequests = empty();
  const referralInvites = empty();
  const span = opts.deadlineMs ?? SEQUENCE_DEADLINE_MS;
  const budget: Budget = {
    units: opts.budgetUnits ?? SEQUENCE_BUDGET,
    deadline: Date.now() + span
  };
  // The reminder stage is last, so its limit is the whole run; each stage
  // before it leaves a reserve, in both currencies.
  const share = (reserve: number): StageLimit => ({
    floor: Math.floor(budget.units * reserve),
    until: budget.deadline - Math.floor(span * reserve)
  });
  const rewardLimit = share(1 - REWARD_SHARE);
  const inviteLimit = share(INVITE_RESERVE);
  const reviewLimit: StageLimit = {
    floor: Math.floor(budget.units * REMINDER_RESERVE),
    until: budget.deadline - Math.floor(span * REMINDER_RESERVE)
  };
  const reminderLimit: StageLimit = { floor: 0, until: budget.deadline };

  const pass = freshPass();
  const pacer = new Pacer(GAP_MS);

  /**
   * One row's legs on the channels its stage sends, and what each may cost.
   * Separate claims over one offer, so a text still goes to a guest whose email
   * bounced or who opted out of email alone. Consent, pause and the channel knob
   * are re-checked off the row: any can change between the select and the send.
   */
  const legsFor = <R extends Row>(
    ctx: Omit<LegContext<R>, 'pass' | 'pacer'>,
    render: { email: () => EmailMessage; sms: () => SmsMessage }
  ): StageLeg[] => {
    const full = { ...ctx, pass, pacer };
    const legs: StageLeg[] = [];
    if (sendsEmail(ctx.row.stageChannels) && canEmail(ctx.row.restaurant, ctx.row.customer)) {
      legs.push({ max: UNIT_EMAIL, run: () => emailLeg(full, render.email) });
    }
    if (sendsSms(ctx.row.stageChannels)) {
      legs.push({ max: UNIT_SMS, run: () => smsLeg(full, render.sms) });
    }
    return legs;
  };

  const reminderRow = (row: Row) => {
    const offers = giftsToShow(row.items, row.offer.chosenItemId);
    const offerUrl = `${origin}/go/${row.offer.token}`;
    const legs = legsFor(
      { row, kind: 'reminder', summary: reminders },
      {
        email: () =>
          reminderEmail({
            restaurantName: row.restaurant.name,
            name: row.customer.name,
            offers,
            offerUrl,
            redemption: row.restaurant.redemption,
            unsubscribeUrl: `${origin}/unsubscribe?token=${row.customer.unsubscribeToken}`,
            contactEmail: row.restaurant.contactEmail ?? undefined,
            postalAddress: row.restaurant.address ?? undefined,
            logoUrl: logoUrl(origin, row.restaurant),
            accent: row.restaurant.accent
          }),
        sms: () =>
          reminderSms({ restaurantName: row.restaurant.name, ...smsOfferText(offers), offerUrl })
      }
    );
    return runLegs(reminders, budget, reminderLimit, pacer, legs);
  };

  const reviewRow = (row: Row) => {
    // Nothing owed rather than nothing affordable, so the stage carries on.
    if (!canRequestReview(row.restaurant)) return Promise.resolve(true);
    const legs = legsFor(
      { row, kind: 'review-request', summary: reviewRequests },
      {
        email: () => reviewRequestEmailFor(reviewContext(row, origin)),
        sms: () => reviewRequestSmsFor(reviewContext(row, origin))
      }
    );
    return runLegs(reviewRequests, budget, reviewLimit, pacer, legs);
  };

  const inviteRow = (row: InviteRow) => {
    // Re-checked off the row, like consent: the owner's switch can move between
    // the select and the send.
    if (!inReferralProgrammeRow({ status: row.referralStatus }, row.customer)) {
      return Promise.resolve(true);
    }
    const legs = legsFor(
      {
        row,
        kind: 'referral-invite',
        summary: referralInvites,
        claimCampaignId: row.claimCampaignId
      },
      {
        email: () => referralInviteEmailFor(inviteContext(row, origin)),
        sms: () => referralInviteSmsFor(inviteContext(row, origin))
      }
    );
    return runLegs(referralInvites, budget, inviteLimit, pacer, legs);
  };

  /**
   * A stage's selection can throw for a reason its rows never reach (an
   * unusable timezone in `inviteHours` is one). Kept to that stage: the ones
   * behind it still get their pass, and the fault is counted where it happened.
   */
  const guarded = async (name: string, errors: { errors: number }, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      errors.errors++;
      console.error(`sequence: ${name} stage failed: ${e instanceof Error ? e.message : e}`);
    }
  };

  // Rewards before anything: a promise already made, and few of them.
  let rewards = emptyRewards();
  await guarded('referral-reward', rewards, async () => {
    rewards = await runReferralRewards(origin, now, budget, pass, rewardLimit);
  });

  // Invites next, in the slot the review request used to have to itself.
  await guarded('referral-invite', referralInvites, () =>
    drainStage(
      budget,
      referralInvites,
      pass,
      () => dueReferralInvites(now, pass),
      inviteRow,
      inviteLimit
    )
  );

  // Review requests before reminders: the reminder stage arrives in cohorts (a birthday
  // morning lands a day's offers at once) and going first would spend the run
  // before a review request went out. A quarter of the run is held back for
  // it, in both currencies (`REMINDER_RESERVE`).
  await guarded('review-request', reviewRequests, () =>
    drainStage(
      budget,
      reviewRequests,
      pass,
      () => dueReviewRequests(now, pass),
      reviewRow,
      reviewLimit
    )
  );
  await guarded('reminder', reminders, () =>
    drainStage(budget, reminders, pass, () => dueReminders(now, pass), reminderRow, reminderLimit)
  );

  // After every stage, so it sees the window as the run left it. Non-throwing:
  // a count that cannot be taken must not fail a run that has delivered mail.
  for (const [kind, summary] of [
    ['reminder', reminders],
    ['review-request', reviewRequests],
    ['referral-invite', referralInvites]
  ] as const) {
    try {
      summary.agedOut = await countAgedOut(kind, now);
    } catch (e) {
      summary.agedOut = null;
      console.error(
        `sequence: could not count ${kind} age-out: ${e instanceof Error ? e.message : e}`
      );
    }
    // `warn`, not `error`: nothing failed; the design is too small for the load.
    if (summary.agedOut) {
      const hours = Math.round(AGE_OUT_BAND_MS / 3_600_000);
      console.warn(
        `sequence: ${summary.agedOut} ${kind}(s) left the window unsent in the last ${hours}h`
      );
    }
  }

  return { reminders, reviewRequests, referralInvites, rewards };
}
