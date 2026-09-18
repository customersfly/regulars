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
import { campaign, customer, message, offer, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { logoUrl } from './logos';
import { claimMessage, releaseClaim, settleMessage } from './offers';
import { giftsToShow, offerItemsJson, parseItems } from './offer-items';
import { smsOfferText } from '$lib/offer-text';
import {
  reviewRequestEmailFor,
  reviewRequestSmsFor,
  type ReviewRequestContext
} from './review-request';
import {
  cacheSmsOptOut,
  canEmail,
  canRequestReview,
  canSms,
  emailEligible,
  engaged,
  engagedAt,
  offerBlocksSend,
  sendsEmail,
  sendsSms,
  smsEligible,
  unengaged
} from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { reminderSms } from './sms/templates/reminder';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms, type SmsMessage } from './sms/twilio';

/**
 * The later stages of the message sequence, run hourly: the reminder (offer
 * issued, gift still unused) and the review request (a day or more after the
 * guest's first engagement). The welcome send lives in the signup action.
 * Each stage drains its window across passes (`drainStage`) rather than
 * sending one fixed batch.
 */

/** Page size per kind, per pass, not per run. `SEQUENCE_BUDGET` bounds the run. */
export const SEQUENCE_PAGE = 15;

/**
 * Far below Resend's 10 rps on purpose: a 429 here settles `failed`, and a
 * failed row blocks the stage from ever being claimed again (`claimMessage`).
 */
export const GAP_MS = 500;

const DAY_MS = 86_400_000;

/**
 * Wall-clock stop for both stages together. The sum with the review refresh
 * is written out in `api/cron/messages/+server.ts`; raise this without
 * redoing it there and the ceiling stops meaning anything.
 */
export const SEQUENCE_DEADLINE_MS = 60_000;

/**
 * What one run may spend, in cost units shared by both stages: an email leg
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

/** What a run may still spend, and when it must stop regardless. */
interface Budget {
  units: number;
  deadline: number;
}

/** Where one stage has to hand over, in both currencies. */
interface StageLimit {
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
function noRowOn(kind: 'reminder' | 'review-request', channel: 'email' | 'sms') {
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
function stillOwed(kind: 'reminder' | 'review-request', sms: SmsPassState) {
  const knob = kind === 'reminder' ? campaign.reminderChannels : campaign.reviewChannels;
  const arms = [
    // 'sms' is a legal value of the column, so the email arm consults the knob too.
    and(inArray(knob, ['email', 'both']), emailEligible(), noRowOn(kind, 'email')),
    // Only where a text could actually go out: an owed row this run will not
    // attempt wins the age-ordered page every pass and holds it against
    // everything behind it, including email to other restaurants.
    isSmsConfigured() && !sms.throttled
      ? and(
          inArray(knob, ['sms', 'both']),
          smsEligible(),
          noRowOn(kind, 'sms'),
          // Spent its day's texts. Same argument, one restaurant at a time.
          sms.exhausted.size > 0 ? notInArray(restaurant.id, [...sms.exhausted]) : undefined
        )
      : undefined
  ].filter(Boolean);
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
    reviewTo: new Date(now.getTime() - 1 * DAY_MS)
  };
}

/**
 * Which campaigns' offers each stage follows up on. One constant so the due
 * selections and the age-out count cannot drift. See docs/decisions.md,
 * "Each follow-up stage has its own channel column".
 */
export const STAGE_CAMPAIGN_TYPES = {
  reminder: ['welcome', 'birthday'],
  'review-request': ['welcome']
} as const;

/** Whether a stage follows offers issued by campaigns of this type. */
export function stageFollows(kind: keyof typeof STAGE_CAMPAIGN_TYPES, type: string): boolean {
  return (STAGE_CAMPAIGN_TYPES[kind] as readonly string[]).includes(type);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Offers issued four to seven days ago whose guest still has not used their
 * gift. Demo restaurants are excluded: the demo never sends follow-ups.
 */
async function dueReminders(now: Date, sms: SmsPassState) {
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
        stillOwed('reminder', sms)
      )
    )
    .orderBy(asc(offer.issuedAt))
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
async function dueReviewRequests(now: Date, sms: SmsPassState) {
  const { reviewFrom, reviewTo } = windows(now);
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
        engaged(),
        gt(engagedAt(), reviewFrom),
        lte(engagedAt(), reviewTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googleReviewUrl),
        stillOwed('review-request', sms)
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
  kind: 'reminder' | 'review-request',
  now = new Date(),
  bandMs = AGE_OUT_BAND_MS
): Promise<number> {
  const { reminderFrom, reviewFrom } = windows(now);
  const reminders = kind === 'reminder';
  const bound = reminders ? reminderFrom : reviewFrom;
  // A whole predicate per branch: a column and an SQL expression are different
  // types to drizzle's `gt`, and a union satisfies neither overload.
  const lower = new Date(bound.getTime() - bandMs);
  const inBand = reminders
    ? and(gt(offer.issuedAt, lower), lte(offer.issuedAt, bound))
    : and(gt(engagedAt(), lower), lte(engagedAt(), bound));

  // A pristine pass state, not the run's: `stillOwed` drops the SMS arm once
  // throttled, which is right for selecting work and wrong for counting loss.
  const sms: SmsPassState = { exhausted: new Set(), throttled: false };

  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES[kind]]),
        reminders ? unengaged() : engaged(),
        reminders ? undefined : isNotNull(restaurant.googleReviewUrl),
        inBand,
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed(kind, sms)
      )
    );

  return row?.n ?? 0;
}

type Row = Awaited<ReturnType<typeof dueReminders>>[number];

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
async function stillEligible(offerId: string, kind: 'reminder' | 'review-request') {
  const [fresh] = await db
    .select({ clickedAt: offer.clickedAt, redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  if (!fresh) return false;
  // The rule lives in sending.ts, shared with the admin retry path.
  return offerBlocksSend(kind, fresh) === null;
}

/** What one leg cost the run (`units`) and whether it has to be paced (`providerCalled`). */
interface LegResult {
  units: number;
  providerCalled: boolean;
}

const FREE: LegResult = { units: 0, providerCalled: false };

/**
 * Claim, re-check, send, settle, for one row. The claim is what makes a
 * re-run safe: a stage already claimed returns null and is skipped.
 */
async function deliver(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => ReturnType<typeof reminderEmail>,
  summary: RunSummary,
  now: Date
): Promise<LegResult> {
  const id = await claimMessage({
    channel: 'email',
    kind,
    recipient: row.customer.email,
    restaurantId: row.restaurant.id,
    customerId: row.customer.id,
    campaignId: row.offer.campaignId,
    offerId: row.offer.id
  });
  if (!id) return FREE;
  summary.claimed++;

  if (!(await stillEligible(row.offer.id, kind))) {
    // Settled rather than deleted, so a later run does not reconsider the offer.
    await settleMessage(id, { status: 'skipped', error: 'offer state changed before send' });
    summary.skipped++;
    return { units: UNIT_EMAIL, providerCalled: false };
  }

  const sent = await sendEmail(row.customer.email, build(row));
  await settleMessage(id, {
    status: sent.ok ? 'sent' : 'failed',
    providerId: sent.ok ? (sent.id ?? null) : null,
    error: sent.ok ? null : (sent.error ?? null)
  });
  if (sent.ok) summary.sent++;
  else summary.failed++;
  return { units: UNIT_EMAIL, providerCalled: true };
}

/**
 * What one pass has learned about texting. `exhausted` is per restaurant;
 * `throttled` is provider-wide.
 */
interface SmsPassState {
  exhausted: Set<string>;
  throttled: boolean;
}

/**
 * The same stage by text. Its own function because the budget is charged
 * before the claim, the number is parsed to E.164 first, and Twilio's 21610
 * is an opt-out to cache rather than a failure to record.
 */
async function deliverSms(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => SmsMessage,
  summary: RunSummary,
  now: Date,
  sms: SmsPassState
): Promise<LegResult> {
  // Recorded per stage as well as per run, or a stage inheriting the flag
  // would finish looking untroubled.
  if (sms.throttled) {
    summary.throttled = true;
    return FREE;
  }
  if (sms.exhausted.has(row.restaurant.id)) return FREE;
  if (!canSms(row.restaurant, row.customer)) return FREE;
  // Before the budget, so an environment with no Twilio secrets cannot spend
  // a restaurant's daily texts proving it cannot text.
  if (!isSmsConfigured()) return FREE;

  const to = toE164(row.customer.phone);
  if (!to) {
    // Claimed and settled `skipped`, not left alone: an unsettled row re-matches
    // `stillOwed` every tick and wins the age-ordered page. Not `failed`: an
    // admin retry will not improve the number.
    const id = await claimMessage({
      channel: 'sms',
      kind,
      recipient: row.customer.phone,
      restaurantId: row.restaurant.id,
      customerId: row.customer.id,
      campaignId: row.offer.campaignId,
      offerId: row.offer.id
    });
    if (id) {
      summary.claimed++;
      await settleMessage(id, { status: 'skipped', error: 'unusable phone number' });
      summary.skipped++;
      // A claim and a settle, and none of the budget upserts.
      return { units: UNIT_EMAIL, providerCalled: false };
    }
    return FREE;
  }

  // Before the claim, so a refusal writes no row and a later pass picks the
  // guest up once the budget resets.
  if (!(await consumeSendSmsBudget(row.restaurant.id))) {
    sms.exhausted.add(row.restaurant.id);
    return FREE;
  }

  // `held` means the tokens are still refundable; the `finally` is the single
  // refund point for every exit that never billed a Twilio call, a throw included.
  let held = true;
  try {
    const id = await claimMessage({
      channel: 'sms',
      kind,
      // E.164 as dialled, so the ledger matches Twilio's own console.
      recipient: to,
      restaurantId: row.restaurant.id,
      customerId: row.customer.id,
      campaignId: row.offer.campaignId,
      offerId: row.offer.id
    });
    // Another pass holds the claim: the tokens are refunded, the round trips charged.
    if (!id) return { units: UNIT_SMS, providerCalled: false };
    summary.claimed++;

    if (!(await stillEligible(row.offer.id, kind))) {
      await settleMessage(id, { status: 'skipped', error: 'offer state changed before send' });
      summary.skipped++;
      return { units: UNIT_SMS, providerCalled: false };
    }

    const texted = await sendSms(to, build(row));
    if (texted.ok) {
      held = false;
      await settleMessage(id, { status: 'sent', providerId: texted.sid });
      summary.sentSms++;
    } else if (texted.rateLimited) {
      // Nothing billed, tokens refundable. Release rather than settle `failed`,
      // which would block the stage for good; the row stays owed.
      await releaseClaim(id);
      sms.throttled = true;
      summary.throttled = true;
    } else if (texted.code === SMS_ERROR_OPTED_OUT) {
      // A STOP we did not know about: cache it and settle `skipped` so it
      // never reaches the admin retry worklist.
      held = false;
      await cacheSmsOptOut(row.customer.id);
      await settleMessage(id, {
        status: 'skipped',
        error: `${SMS_ERROR_OPTED_OUT}: recipient opted out`
      });
      summary.skipped++;
    } else {
      held = false;
      await settleMessage(id, {
        status: 'failed',
        error: (texted.code ? `${texted.code}: ${texted.error}` : texted.error).slice(0, 200)
      });
      summary.failedSms++;
    }
    return { units: UNIT_SMS, providerCalled: true };
  } finally {
    if (held) await refundSendSmsBudget(row.restaurant.id);
  }
}

/**
 * Runs one row's delivery, keeping a failure to that row; it goes unclaimed
 * and the next run picks it up. A throw is charged a unit, or a fault that
 * throws for every row would re-select the same page until the deadline.
 */
async function attempt(summary: RunSummary, run: () => Promise<LegResult>): Promise<LegResult> {
  try {
    return await run();
  } catch (e) {
    summary.errors++;
    console.error(`sequence: row failed: ${e instanceof Error ? e.message : e}`);
    return { units: 1, providerCalled: false };
  }
}

/** One channel's attempt at one row, and the most it can cost. */
interface Leg {
  max: number;
  run: () => Promise<LegResult>;
}

/**
 * Runs one row's legs in order, pacing between provider calls and charging
 * the budget as it goes. Returns whether it got through all of them.
 * Affordability is checked per leg against its worst case; stopping between
 * legs costs nothing, since an unclaimed text is still owed.
 */
async function runLegs(
  summary: RunSummary,
  budget: Budget,
  limit: StageLimit,
  legs: Leg[]
): Promise<boolean> {
  for (const leg of legs) {
    if (budget.units - limit.floor < leg.max || Date.now() >= limit.until) return false;
    const result = await attempt(summary, leg.run);
    budget.units -= result.units;
    if (result.providerCalled) await sleep(GAP_MS);
  }
  return true;
}

/**
 * One stage, drained page by page until the window is empty or the run runs
 * out. Each pass sees strictly less than the last (`claimMessage` refuses a
 * stage with any row, `stillOwed` drops settled rows); the stops below add
 * the guarantee that every pass moves, or a page that cannot progress is
 * re-queried until the deadline.
 */
async function drainStage(
  budget: Budget,
  summary: RunSummary,
  sms: SmsPassState,
  due: () => Promise<Row[]>,
  processRow: (row: Row) => Promise<boolean>,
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
    const throttledBefore = sms.throttled;
    const exhaustedBefore = sms.exhausted.size;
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
    // query: a throttle drops the SMS arm, an exhausted restaurant drops its
    // rows. Both facts are monotonic, so the loop stays bounded.
    const narrowed = sms.throttled !== throttledBefore || sms.exhausted.size !== exhaustedBefore;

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
 * Runs both stages. `origin` builds the links in the mail, so it must be the
 * public origin, not the cron caller's request. `opts` exists for the tests.
 */
export async function runSequence(
  origin: string,
  now = new Date(),
  opts: { deadlineMs?: number; budgetUnits?: number } = {}
): Promise<{ reminders: RunSummary; reviewRequests: RunSummary }> {
  const reminders = empty();
  const reviewRequests = empty();
  const sms: SmsPassState = { exhausted: new Set(), throttled: false };
  const span = opts.deadlineMs ?? SEQUENCE_DEADLINE_MS;
  const budget: Budget = {
    units: opts.budgetUnits ?? SEQUENCE_BUDGET,
    deadline: Date.now() + span
  };
  // The reminder stage is last, so its limit is the whole run; the review
  // stage's is the reserve.
  const reviewLimit: StageLimit = {
    floor: Math.floor(budget.units * REMINDER_RESERVE),
    until: budget.deadline - Math.floor(span * REMINDER_RESERVE)
  };
  const reminderLimit: StageLimit = { floor: 0, until: budget.deadline };

  /** One reminder row: both legs, and what they cost. */
  const reminderRow = (row: Row) => {
    const legs: Leg[] = [];
    // Consent, pause and the channel knob are re-checked off the row: any can
    // change between the select and the send. The offer is re-read in `deliver`.
    if (sendsEmail(row.stageChannels) && canEmail(row.restaurant, row.customer)) {
      legs.push({
        max: UNIT_EMAIL,
        run: () =>
          deliver(
            row,
            'reminder',
            (r) =>
              reminderEmail({
                restaurantName: r.restaurant.name,
                name: r.customer.name,
                offers: giftsToShow(r.items, r.offer.chosenItemId),
                offerUrl: `${origin}/go/${r.offer.token}`,
                redemption: r.restaurant.redemption,
                unsubscribeUrl: `${origin}/unsubscribe?token=${r.customer.unsubscribeToken}`,
                contactEmail: r.restaurant.contactEmail ?? undefined,
                postalAddress: r.restaurant.address ?? undefined,
                logoUrl: logoUrl(origin, r.restaurant),
                accent: r.restaurant.accent
              }),
            reminders,
            now
          )
      });
    }

    // Separate claims over one offer, so a text still goes to a guest whose
    // email bounced or who opted out of email alone.
    if (sendsSms(row.stageChannels)) {
      legs.push({
        max: UNIT_SMS,
        run: () =>
          deliverSms(
            row,
            'reminder',
            (r) =>
              reminderSms({
                restaurantName: r.restaurant.name,
                ...smsOfferText(giftsToShow(r.items, r.offer.chosenItemId)),
                offerUrl: `${origin}/go/${r.offer.token}`
              }),
            reminders,
            now,
            sms
          )
      });
    }

    return runLegs(reminders, budget, reminderLimit, legs);
  };

  const reviewRow = (row: Row) => {
    // Nothing owed rather than nothing affordable, so the stage carries on.
    if (!canRequestReview(row.restaurant)) return Promise.resolve(true);
    const legs: Leg[] = [];
    if (sendsEmail(row.stageChannels) && canEmail(row.restaurant, row.customer)) {
      legs.push({
        max: UNIT_EMAIL,
        run: () =>
          deliver(
            row,
            'review-request',
            (r) => reviewRequestEmailFor(reviewContext(r, origin)),
            reviewRequests,
            now
          )
      });
    }

    if (sendsSms(row.stageChannels)) {
      legs.push({
        max: UNIT_SMS,
        run: () =>
          deliverSms(
            row,
            'review-request',
            (r) => reviewRequestSmsFor(reviewContext(r, origin)),
            reviewRequests,
            now,
            sms
          )
      });
    }

    return runLegs(reviewRequests, budget, reviewLimit, legs);
  };

  // Review requests first: the reminder stage arrives in cohorts (a birthday
  // morning lands a day's offers at once) and going first would spend the run
  // before a review request went out. A quarter of the run is held back for
  // it, in both currencies (`REMINDER_RESERVE`).
  await drainStage(
    budget,
    reviewRequests,
    sms,
    () => dueReviewRequests(now, sms),
    reviewRow,
    reviewLimit
  );
  await drainStage(
    budget,
    reminders,
    sms,
    () => dueReminders(now, sms),
    reminderRow,
    reminderLimit
  );

  // After both stages, so it sees the window as the run left it. Non-throwing:
  // a count that cannot be taken must not fail a run that has delivered mail.
  for (const [kind, summary] of [
    ['reminder', reminders],
    ['review-request', reviewRequests]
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

  return { reminders, reviewRequests };
}
