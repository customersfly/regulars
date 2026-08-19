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
import { isEmailConfigured, sendEmail } from './email/resend';
import { reminderEmail } from './email/templates/reminder';
import { logoUrl } from './logos';
import { claimMessage, releaseClaim, settleMessage } from './offers';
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
  offerBlocksSend,
  sendsEmail,
  sendsSms,
  smsEligible
} from './sending';
import { consumeSendSmsBudget, refundSendSmsBudget } from './sms/limits';
import { toE164 } from './sms/phone';
import { reminderSms } from './sms/templates/reminder';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms, type SmsMessage } from './sms/twilio';

/**
 * The later stages of the message sequence (functional spec §4).
 *
 * Two of them, and they no longer answer to the same trigger:
 *
 * - the **reminder**, four days after an offer is issued and still unredeemed,
 *   which nothing but a clock can notice;
 * - the **review request**, which `sendReviewRequestNow` at the foot of this
 *   file sends from the redemption that earned it. The hourly window here is
 *   its backstop, for the redemptions whose inline send never wrote a row
 *   (decisions.md §29).
 *
 * The welcome send is immediate and lives in the signup action.
 *
 * Each stage drains its window across as many passes as the run's budget
 * affords, rather than sending one fixed batch and leaving the rest — see
 * `drainStage`, and decisions.md §25 for what forced it.
 */

/**
 * Page size — per kind, per *pass*, not per run. Small on purpose: see the
 * pacing note on `GAP_MS`. How much a run may send is `SEQUENCE_BUDGET`.
 */
export const SEQUENCE_PAGE = 15;

/**
 * Resend's documented limit is 10 requests a second per team, so this is far
 * more conservative than it needs to be — deliberately. This stage sends at
 * most 30 emails an hour and has no throughput pressure whatsoever, while a
 * 429 here is expensive rather than merely slow: the send settles as `failed`,
 * and a failed row blocks that stage from ever being claimed again (see
 * `claimMessage`). The broadcast drain, which does care about throughput,
 * paces from the real limit instead.
 */
export const GAP_MS = 500;

const DAY_MS = 86_400_000;

/**
 * Wall-clock stop for both stages together.
 *
 * This job still shares its request — with the demo purge and the review
 * refresh — but no longer with the birthday automation, which is where these
 * extra 25 seconds came from: 60s here plus 5-10s of review refresh is ~65-70s
 * of the ~90-100s the cron Worker's fetch allows, against ~80s before. The sum
 * is written out in `api/cron/messages/+server.ts`; raise this without redoing
 * it there and the ceiling stops meaning anything.
 *
 * At `GAP_MS` this admits roughly 120 provider calls where 35 seconds admitted
 * 70 — which is the only lever left on how fast a cohort drains, and the reason
 * the birthday job was moved rather than merely tidied.
 */
export const SEQUENCE_DEADLINE_MS = 60_000;

/**
 * What one run may spend, in cost units shared by both stages.
 *
 * Charged in cost rather than recipients, like the birthday job's: an email leg
 * is ~4 subrequests (claim, re-check, send, settle) and costs 1, while a text
 * is ~6 (two budget upserts on top) and costs 2. Counting recipients instead
 * would let a sequence texting both stages spend half again as many
 * subrequests as the endpoint budgets for this job.
 *
 * Set to bite just *before* the clock, which is the relationship worth keeping
 * when either number moves: 168 units is 56 both-channel guests, and 56 guests
 * at two paced legs each is 56 of `SEQUENCE_DEADLINE_MS`'s 60 seconds.
 *
 * In practice the deadline stops a run first in every channel mix, because a
 * leg costs nearer 0.85s than the 0.5s of pacing alone once the provider and
 * the database are counted. This is a ceiling on cost, not a prediction of
 * throughput; it is sized so that it never becomes what binds by accident.
 */
export const SEQUENCE_BUDGET = 168;

/**
 * What each leg costs, and — just as importantly — the most it can cost.
 *
 * A leg is charged after it runs, because only then is it known whether it
 * claimed anything. Affordability has to be decided the other way round, on
 * what the leg could *at worst* cost, or the budget is not a ceiling: a
 * recipient on both channels costs three, and starting one with a single unit
 * left overspends by two however carefully it is charged afterwards.
 */
const UNIT_EMAIL = 1;
const UNIT_SMS = 2;

/**
 * The share of a run the first stage may not take.
 *
 * Applied to *both* currencies, because reserving one is reserving neither. A
 * quarter of the units is no use to a stage with no time left to spend them in,
 * and the two do not bind in the same conditions: email paces at `GAP_MS` and
 * costs a single unit, so the deadline runs out long before the budget does —
 * and email alone is what `reminder_channels` defaults to, so it is the common
 * case rather than the exotic one. The first version of this reserve held back
 * units only, which left the guarantee true and worthless: at the 35-second
 * deadline of the time, ~70 review emails spent the whole clock while ~26 units
 * sat nominally reserved, and the reminder stage opened on an expired deadline
 * and sent nothing. The shape survives the retune; only the numbers moved.
 *
 * Kept at a quarter now that redemptions send their own review requests
 * (decisions.md §29), for a stronger reason than before rather than a weaker
 * one. In the ordinary case the review stage selects nothing at all, so the
 * reserve costs the run nothing. The case it exists for is the first tick after
 * a provider outage, when up to two days of unclaimed review requests arrive at
 * this job at once — which is precisely the burst it was sized against, and the
 * moment the reminder stage can least afford to be starved.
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
   * Rows *selected*, summed over the stage's passes. A row a pass could not
   * progress — an already-held claim, a restaurant out of texts — is selected
   * again by the next pass and counted again, so this is work seen rather than
   * guests reached. `claimed` is the one that counts each row once.
   */
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  /** Texts, counted apart from emails — one costs money and the other doesn't. */
  sentSms: number;
  failedSms: number;
  /** Claimed, then found ineligible before the send — see `stillEligible`. */
  skipped: number;
  /** Rows abandoned because something threw. The rest of the run continues. */
  errors: number;
  /**
   * True when the stage ended with work left: the budget, the deadline, or a
   * full page it could make no progress on.
   */
  stopped: boolean;
  /**
   * The provider refused on its own rate limit at some point in this run.
   *
   * Worth a field of its own because it is the one condition `stopped` cannot
   * report. Once a text is refused the run stops selecting SMS-owed rows at
   * all, so the stage reaches an honestly empty page and finishes *clean* while
   * every one of those guests is still owed a text. Without this the log would
   * say a drained window and mean a silenced channel.
   */
  throttled: boolean;
  /**
   * Offers that left this stage's window still owed it — see `countAgedOut`,
   * whose doc explains why this is a rate rather than a total, and why it is
   * counted with the sender's own rule.
   *
   * `null` means the count itself failed, which is not the same as zero and
   * must not be read as one.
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
 *
 * Without this the page is picked purely by age, so once more than
 * `SEQUENCE_PAGE` offers are eligible at once the same already-sent rows win
 * the limit every time — `claimMessage` rejects them all and the pass does
 * nothing, while the offers behind them are never selected at all and
 * eventually age out of the window unmailed. The claim still decides who may
 * send; this only stops a page being spent on rows that have already had their
 * turn. It is also what makes `drainStage` terminate: settling a row is what
 * takes it out of the next page.
 *
 * "Owed on **some** channel", not "on all of them": once a stage can text as
 * well as mail, an offer whose email went out and whose text did not is still
 * owed the text, and a rule keyed on the email row alone would never select it
 * again. Guest eligibility is folded in for the same reason — a guest who never
 * consented to texts is not owed one, and treating them as owed would hold a
 * stage open forever.
 *
 * Uses `message_offer_kind_idx` on (offerId, kind).
 */
function stillOwed(kind: 'reminder' | 'review-request', sms: SmsPassState) {
  // Each stage has its own column now — one knob could not hold "review texts
  // on, reminder texts off", which is the default (decisions.md §30).
  const knob = kind === 'reminder' ? campaign.reminderChannels : campaign.reviewChannels;
  const arms = [
    // The email arm consults the knob too: 'sms' is a legal value of the
    // column's documented domain, and an arm that ignored it would keep
    // emailing a sequence somebody configured as text-only. The send legs
    // repeat the check against the fresher row, as they do for consent.
    and(inArray(knob, ['email', 'both']), emailEligible(), noRowOn(kind, 'email')),
    // Built only where a text could actually go out — statically, because the
    // environment has no Twilio secrets, and now dynamically, because this run
    // has already learned it cannot text. Both matter for the same reason: a
    // text this run will not attempt leaves its row owed, and an owed row is
    // selected again by the next pass. Being the oldest, those rows win the
    // age-ordered page and hold it against everything behind them — including
    // *email* to other restaurants entirely, which is how one Twilio 429 used
    // to cap a run at a single page of mail. Excluding them here is what keeps
    // debt on a blocked channel from occupying the page.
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
 * Windows are plain UTC, with no timezone conversion, because each one is
 * anchored to something the guest themselves did at a human local hour — a
 * signup, a redemption. Adding 96 or 24 hours lands at that same local hour by
 * construction. Converting to the restaurant's zone would actually be worse: it
 * would bunch every restaurant's sends into one local moment.
 *
 * Both windows are bounded *below* as well as above. Without that, the first
 * run after deploy would mail every unredeemed offer ever issued, and a run
 * after downtime would do the same. The cost is honest and worth knowing: an
 * offer that falls past the lower bound never gets that stage. It shows up as
 * an absent row, not as an error — nothing to see on the retry worklist, which
 * lists failures.
 *
 * The reminder window is three days wide rather than one, so a cohort has ~72
 * hourly passes to drain instead of 24. Broadcast offers no longer enter the
 * window at all (`STAGE_CAMPAIGN_TYPES` — decisions.md §30), which removes the
 * flood that width was originally sized for, but the width and the drain
 * machinery stay: birthday cohorts still arrive concentrated — one morning
 * tick per timezone — and the budget-and-deadline logic is what bounds every
 * run regardless of who is in it. See decisions.md §25.
 *
 * The review window runs right up to `now`, because this stage no longer
 * discovers its own work: the redemption sends it, and the window is what
 * catches a send that never happened (decisions.md §29). It reaches two days
 * back so an outage has ~48 passes to recover in, and it stops at the present
 * rather than a settling delay behind it — a redemption at 12:00:30 and a tick
 * at 12:07 do not race, because the *claim* is what stops a double send and not
 * the clock. If the inline send claimed, the offer is excluded here; if it
 * never claimed, this tick is exactly when it should go out.
 *
 * Exported because the campaigns page has to answer "who does this switch
 * text?" with the same window this job selects on. Switching a stage's channel
 * column on does not merely change what future guests get: every offer already
 * inside that stage's window is owed the SMS leg the moment the column flips,
 * and the next hourly pass sends it. A confirmation dialog that computed its
 * own idea of the window would understate that, which is the direction that
 * costs money.
 */
export function windows(now: Date) {
  return {
    reminderFrom: new Date(now.getTime() - 7 * DAY_MS),
    reminderTo: new Date(now.getTime() - 4 * DAY_MS),
    reviewFrom: new Date(now.getTime() - 2 * DAY_MS),
    reviewTo: now
  };
}

/**
 * Which campaigns' offers each stage follows up on.
 *
 * One constant rather than a filter written into each query, so the due
 * selections, the age-out count and the redemption's inline send cannot drift
 * into three answers. Reminders follow the automations — a broadcast is one
 * message by definition, and a "still waiting for you" text days after a blast
 * is a second campaign nobody composed. The review request follows the welcome
 * offer alone: the ask belongs to the first-visit loop, and a birthday or
 * broadcast redemption is a regular already (decisions.md §30).
 */
export const STAGE_CAMPAIGN_TYPES = {
  reminder: ['welcome', 'birthday'],
  'review-request': ['welcome']
} as const;

/**
 * Whether a stage follows offers issued by campaigns of this type.
 *
 * The lookup, exported beside the constant so the other encodings of the
 * policy — the page's switch flags, the preview's stage list — are derived
 * from it rather than hand-mirrored. A mirror kept in sync by comment is how
 * the sender and the page drift into disagreeing about whether a stage
 * exists (decisions.md §30).
 */
export function stageFollows(kind: keyof typeof STAGE_CAMPAIGN_TYPES, type: string): boolean {
  return (STAGE_CAMPAIGN_TYPES[kind] as readonly string[]).includes(type);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Offers issued four to seven days ago whose guest still hasn't redeemed.
 *
 * Demo restaurants are excluded: spec §8 says the reminder and review-request
 * emails are not sent on their real multi-day schedule during the demo, which
 * is what the on-screen previews at /demo/messages exist for.
 */
async function dueReminders(now: Date, sms: SmsPassState) {
  const { reminderFrom, reminderTo } = windows(now);
  return db
    .select({
      offer,
      customer,
      restaurant,
      stageChannels: campaign.reminderChannels,
      campaignType: campaign.type
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    // The stages hang off the campaign that issued the offer, because `kind`
    // is the stage, not the campaign (decisions.md §6). This join is the only
    // way to ask whether the stage runs at all, and on which channels.
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES.reminder]),
        isNull(offer.redeemedAt),
        gt(offer.expiresAt, now),
        gt(offer.issuedAt, reminderFrom),
        lte(offer.issuedAt, reminderTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        stillOwed('reminder', sms)
      )
    )
    .orderBy(asc(offer.issuedAt))
    .limit(SEQUENCE_PAGE);
}

/**
 * Redemptions from the last two days whose review request never got written.
 *
 * The backstop, not the trigger: `sendReviewRequestNow` sends this stage from
 * the redemption itself, and everything that reaches here is a case where that
 * send left no ledger row at all — no provider configured, the restaurant's SMS
 * budget spent, a review link or a texting switch turned on after the visit, a
 * restaurant unpaused since, or a request that died before it could claim.
 * `stillOwed` selects on exactly that absence.
 *
 * What it must never be asked to do is retry a row that *was* written and
 * failed. A `failed` row is a claim, so it blocks this query by design — that
 * guest belongs to the admin retry worklist (decisions.md §12), which will not
 * mail a dead address forty-eight times.
 */
async function dueReviewRequests(now: Date, sms: SmsPassState) {
  const { reviewFrom, reviewTo } = windows(now);
  return db
    .select({
      offer,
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
        isNotNull(offer.redeemedAt),
        gt(offer.redeemedAt, reviewFrom),
        lte(offer.redeemedAt, reviewTo),
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googleReviewUrl),
        stillOwed('review-request', sms)
      )
    )
    .orderBy(asc(offer.redeemedAt))
    .limit(SEQUENCE_PAGE);
}

/**
 * How far below a window's lower bound `countAgedOut` looks.
 *
 * Three hours rather than the one hour between ticks, and the difference is the
 * difference between a rate and a ledger. Cloudflare promises cron triggers
 * eventually rather than punctually, so a band exactly one tick wide would miss
 * an offer entirely whenever a tick ran late and count one twice whenever a
 * tick ran early — and the number that matters here is "is this happening",
 * which a lossy count answers badly and an overlapping one answers fine.
 */
export const AGE_OUT_BAND_MS = 3 * 3_600_000;

/**
 * Offers that left this stage's window still owed it.
 *
 * The failure this exists to name is the one the whole drain was built for, and
 * it is invisible by construction: an offer past the lower bound has no
 * `message` row at all — not a failed one — so it appears in no summary, no
 * log and no retry worklist, which lists failures (§12). `stopped` cannot say
 * it either, because a stage that drained everything it could still *see*
 * finished honestly.
 *
 * Counted with the sender's own rule rather than a second one written to
 * resemble it: same joins, same `stillOwed`, same demo and pause and expiry
 * checks, and only the date range moved to the band below the bound. That is
 * the `owedOn` / `countRemainingRecipients` discipline from the broadcast side
 * — a count that answers a different question from the send it describes is
 * worse than no count.
 *
 * **Read it as a rate, not a total.** The band overlaps consecutive runs, so
 * one offer can be counted by up to three of them. It says "offers are ageing
 * out", never how many.
 *
 * For review requests the bar it reports against is now much higher, and the
 * number should be read accordingly: since the redemption itself sends that
 * stage, a review request that ages out is one that got neither an inline send
 * *nor* forty-eight backstop passes — a double failure, not a busy hour.
 */
export async function countAgedOut(
  kind: 'reminder' | 'review-request',
  now = new Date(),
  bandMs = AGE_OUT_BAND_MS
): Promise<number> {
  const { reminderFrom, reviewFrom } = windows(now);
  const reminders = kind === 'reminder';
  const bound = reminders ? reminderFrom : reviewFrom;
  const anchor = reminders ? offer.issuedAt : offer.redeemedAt;

  // Deliberately a *pristine* pass state, not the run's — the one place this
  // parts company with the sender. `stillOwed` drops the SMS arm once a run has
  // been throttled, which is right for selecting work and exactly wrong for
  // counting loss: a guest whose text died to a 429 and who then aged out is
  // the loss. Sharing the run's state here would quietly subtract precisely the
  // cases worth reporting. `isSmsConfigured()` still applies, and should: a
  // deployment that cannot text owes nobody a text.
  const sms: SmsPassState = { exhausted: new Set(), throttled: false };

  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(
      and(
        // The sender's own rule again: an offer from a campaign whose type the
        // stage never follows up on is deliberately unsent, not a loss.
        inArray(campaign.type, [...STAGE_CAMPAIGN_TYPES[kind]]),
        reminders ? isNull(offer.redeemedAt) : isNotNull(offer.redeemedAt),
        reminders ? gt(offer.expiresAt, now) : undefined,
        reminders ? undefined : isNotNull(restaurant.googleReviewUrl),
        gt(anchor, new Date(bound.getTime() - bandMs)),
        lte(anchor, bound),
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
 *
 * The non-null assertion is `canRequestReview`'s, which every caller runs before
 * building a leg — a restaurant with no review link is a send to skip, not a
 * message to render.
 */
function reviewContext(row: Row, origin: string): ReviewRequestContext {
  return {
    restaurantName: row.restaurant.name,
    firstName: row.customer.firstName,
    googleReviewUrl: row.restaurant.googleReviewUrl!,
    unsubscribeToken: row.customer.unsubscribeToken,
    offerToken: row.offer.token,
    contactEmail: row.restaurant.contactEmail,
    postalAddress: row.restaurant.address,
    slug: row.restaurant.slug,
    logoKey: row.restaurant.logoKey,
    origin
  };
}

/**
 * Whether the offer still deserves this stage, read fresh.
 *
 * The batch was selected seconds ago and is worked through one row at a time,
 * so an offer can be redeemed — or a redemption undone by an admin — in the
 * gap. Without this a guest who redeems mid-batch is told their gift is still
 * waiting. The row-level re-check above only covers the guest's own consent
 * and the restaurant's pause; this covers the offer itself.
 */
async function stillEligible(offerId: string, kind: 'reminder' | 'review-request', now: Date) {
  const [fresh] = await db
    .select({ redeemedAt: offer.redeemedAt, expiresAt: offer.expiresAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  if (!fresh) return false;
  // The rule itself lives in sending.ts, because the admin retry path asks the
  // same question of a row it already holds. Only the fresh re-read is local.
  // `now` is the run's clock, not `new Date()`: the due queries already
  // answered as of that instant, and a second clock here re-decides expiry
  // mid-batch — invisible in production, where the two are milliseconds
  // apart, but it makes the run's outcome a function of two times, not one.
  return offerBlocksSend(kind, fresh, now) === null;
}

/**
 * What one leg cost the run, and whether it has to be paced.
 *
 * Two numbers rather than the old boolean because the run now spends a budget:
 * `providerCalled` still decides the sleep, and `units` is what the budget is
 * charged. A leg that bailed before claiming anything costs nothing — it did
 * no work worth counting and, importantly, made no round trip a later pass
 * will have to make again.
 */
interface LegResult {
  units: number;
  providerCalled: boolean;
}

const FREE: LegResult = { units: 0, providerCalled: false };

/**
 * Claim, re-check, send, settle — in that order, for one row. The claim is what
 * makes this safe to run again: a stage already claimed returns null and is
 * skipped, so a re-run mails nobody twice.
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

  if (!(await stillEligible(row.offer.id, kind, now))) {
    // Settled rather than deleted: the row is the record that this stage was
    // considered and consciously not sent, and leaving it in place stops a
    // later run reconsidering an offer whose moment has passed.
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
 * What one pass has learned about texting that every later row should respect.
 *
 * `exhausted` is per restaurant — the batch spans restaurants, and one
 * restaurant spending its own daily cap says nothing about the next row's.
 * `throttled` is provider-wide: a Twilio 429 applies to every text this pass
 * could still send, whoever it is for.
 */
interface SmsPassState {
  exhausted: Set<string>;
  throttled: boolean;
}

/**
 * The same stage by text. Its own function rather than a channel parameter on
 * `deliver`, because three of the steps genuinely differ: the budget is charged
 * *before* the claim, the number has to be parsed to E.164 first, and Twilio's
 * 21610 is an opt-out to cache rather than a delivery failure to record
 * (decisions.md §23).
 *
 * Costs the run two units against an email leg's one — the budget upserts are
 * two subrequests nothing on the email side pays — and paces on
 * `providerCalled`, as `deliver` does.
 */
async function deliverSms(
  row: Row,
  kind: 'reminder' | 'review-request',
  build: (row: Row) => SmsMessage,
  summary: RunSummary,
  now: Date,
  sms: SmsPassState
): Promise<LegResult> {
  // Recorded per stage as well as per run: the query stops selecting SMS-owed
  // rows once this is set, so a stage that inherits the flag from the one
  // before it would otherwise finish looking untroubled.
  if (sms.throttled) {
    summary.throttled = true;
    return FREE;
  }
  if (sms.exhausted.has(row.restaurant.id)) return FREE;
  if (!canSms(row.restaurant, row.customer)) return FREE;
  // Before the budget, so an environment with no Twilio secrets cannot spend a
  // restaurant's daily texts proving it cannot text. `stillOwed` already
  // refuses to select SMS-owed rows when unconfigured; this is the belt for a
  // row the email arm selected.
  if (!isSmsConfigured()) return FREE;

  const to = toE164(row.customer.phone);
  if (!to) {
    // A number we cannot dial. Claimed and settled `skipped` rather than
    // returned from silently: a row that never settles re-matches `stillOwed`
    // on every hourly tick for the whole window, and — the batch being
    // age-ordered — wins a slot each time, starving the rows behind it. Not
    // `failed`: the number predates the signup form's E.164 validation and an
    // admin retry will not improve it. Mirrors the fan-out engine's rule.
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

  // Before the claim, so a refusal writes no row: the guest is simply still
  // owed their text and a later pass picks them up once the window resets. The
  // per-restaurant note stops this pass re-asking for rows behind the same
  // exhausted ceiling — each ask is two subrequests that can only say no again.
  if (!(await consumeSendSmsBudget(row.restaurant.id))) {
    sms.exhausted.add(row.restaurant.id);
    return FREE;
  }

  // From here down, `held` means the tokens are still refundable, and the
  // `finally` is the single refund point for every way out that never billed
  // a Twilio call: a claim another pass already holds, a stale offer, a
  // provider throttle — and, crucially, a *throw*. `claimMessage` throws on
  // purpose, `attempt()` swallows the throw, and per-exit refunds left that
  // path leaking a token per error.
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
    // Another pass claimed this stage between the select and here — the
    // tokens bought no send, and the `finally` returns them. Charged all the
    // same: the two budget upserts and the claim were spent finding out.
    if (!id) return { units: UNIT_SMS, providerCalled: false };
    summary.claimed++;

    if (!(await stillEligible(row.offer.id, kind, now))) {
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
      // Twilio declined on its own limits: nothing went out, nothing was
      // billed, the tokens stay refundable. Settling `failed` would block
      // this stage from ever being claimed again (see `claimMessage`), so the
      // claim is released and the pass stops texting — the row stays owed and
      // the next hourly pass resumes it.
      await releaseClaim(id);
      sms.throttled = true;
      summary.throttled = true;
    } else if (texted.code === SMS_ERROR_OPTED_OUT) {
      // Not a failure: Twilio reporting a STOP we did not know about. The
      // call happened, so the tokens are spent. Cached so later stages skip
      // the call, and settled `skipped` so it never reaches the admin retry
      // worklist — a one-click re-send to somebody who opted out is a
      // compliance bug rather than a convenience.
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
 * Runs one row's delivery, keeping a failure to that row.
 *
 * `claimMessage` throws on purpose — a claim it could not write is a send that
 * must not happen — but a transient database error on one guest is no reason
 * to abandon the other fourteen, the whole second stage, and the demo purge
 * that runs after this. The row simply goes unclaimed and next run picks it up.
 *
 * A throw is charged a unit rather than nothing. It made round trips before it
 * failed, and — since a stage now loops — a fault that throws for every row
 * must cost the budget something, or the drain would re-select the same page
 * until the deadline.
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
 * Runs one row's legs in order, pacing between provider calls, and charges the
 * budget as it goes. Returns whether it got through all of them.
 *
 * The affordability check is per leg rather than per row, and against the
 * leg's worst case rather than its outcome. A recipient on both channels costs
 * three units, so a row-level check let one begin with a single unit left and
 * finish two under — enough to cross the reminder stage's reserve, and to
 * report a clean run while over the ceiling. Stopping between the two legs
 * costs nothing: the text is simply not claimed, and `stillOwed` hands the
 * guest to the next tick, which is the same state a throttle leaves behind.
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
 * One stage, drained page by page until the window is empty or the run runs out
 * of budget.
 *
 * The old code ran a single page per stage per tick, which put a hard ceiling
 * of 24 x `SEQUENCE_PAGE` — 360 reminders — on a day, for the whole system.
 * That is fine for the trickle of organic signups it was written for and wrong
 * the first time a cohort enters the window together, and everything past the
 * ceiling ages out unmailed — no row, no failure, nothing on the retry
 * worklist. The cohort that taught this was a broadcast offer drop; broadcasts
 * are since excluded from follow-ups entirely (§30), but a birthday morning
 * still lands its whole day's offers in the window at one instant per
 * timezone. See decisions.md §25.
 *
 * Looping is safe because of what the claim already guarantees. `claimMessage`
 * refuses a stage that has any row at all, and `stillOwed` drops settled rows
 * from selection, so each pass sees strictly less than the last and a row can
 * never be sent twice. What the loop has to add is the guarantee the claim
 * cannot give: that every pass *moves*. Hence the stops below — without them a
 * page that cannot progress is simply re-queried until the deadline.
 */
async function drainStage(
  budget: Budget,
  summary: RunSummary,
  sms: SmsPassState,
  due: () => Promise<Row[]>,
  processRow: (row: Row) => Promise<boolean>,
  /** Where to hand over. Defaults to the whole run — the last stage's share. */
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
    // What the run knew about texting before this page. If the page changes it,
    // the next query is a strictly narrower one — see below.
    const throttledBefore = sms.throttled;
    const exhaustedBefore = sms.exhausted.size;
    for (const row of rows) {
      if (budget.units <= limit.floor || Date.now() >= limit.until) {
        summary.stopped = true;
        return;
      }
      // The row charges the budget itself, a leg at a time, and says whether it
      // got through them all. It did not only if it ran out of room.
      if (!(await processRow(row))) {
        summary.stopped = true;
        return;
      }
    }

    // A short page is the window's tail: re-querying could only return the
    // rows this pass just settled, which `stillOwed` no longer selects.
    if (rows.length < SEQUENCE_PAGE) return;

    // A page that claimed nothing still moves the run on if it *learned*
    // something, because what it learns narrows the query: a throttle drops the
    // SMS arm, an exhausted restaurant drops its own rows. The next page is
    // then a different page — precisely the rows that were crowded out — so
    // stopping here would be giving up one query short. This is not a way round
    // the termination argument: both facts are monotonic (a throttle flips
    // once, the exhausted set only grows and is bounded by the restaurants in
    // the window), so they can only extend the loop a bounded number of times,
    // and each one permanently removes a class of rows from every later query.
    const narrowed = sms.throttled !== throttledBefore || sms.exhausted.size !== exhaustedBefore;

    // Nothing claimed off a full page, and nothing learned: every row was
    // blocked by something this pass cannot clear — a claim another pass holds,
    // a consent flipped since the select. The next page would be the same rows.
    // Any claim at all, even one settled `failed`, is progress: `stillOwed`
    // stops selecting it.
    //
    // This is deliberately the *only* thing that ends a full page, and in
    // particular a Twilio throttle does not. A throttle is the one case where a
    // claim is released rather than settled, so the row stays owed and wins the
    // age-ordered page again — but `deliverSms` turns every later text into a
    // pre-claim no-op, so the pass after a throttle claims nothing and stops
    // here anyway, one query later. Stopping on the throttle flag itself cost
    // far more than that query: the flag is per *run*, not per restaurant or
    // channel, so one restaurant's 429 ended the email drain for every
    // restaurant in the same run — the 360-a-day ceiling this loop exists to
    // remove, back again on any 429.
    if (summary.claimed === claimedBefore && !narrowed) {
      summary.stopped = true;
      return;
    }
  }
}

/**
 * Runs both stages. `origin` builds the links in the mail, so it has to be the
 * public origin of the deployment rather than anything derived from the cron
 * caller's own request.
 *
 * `opts` exists for the tests, which need a run that stops somewhere provable
 * rather than after a full minute of real time. Production passes neither.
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
  // Where each stage has to hand over. The reminder stage is last, so its limit
  // is the whole run; the review stage's is the reserve — see below.
  const reviewLimit: StageLimit = {
    floor: Math.floor(budget.units * REMINDER_RESERVE),
    until: budget.deadline - Math.floor(span * REMINDER_RESERVE)
  };
  const reminderLimit: StageLimit = { floor: 0, until: budget.deadline };

  /** One reminder row: both legs, and what they cost. */
  const reminderRow = (row: Row) => {
    const legs: Leg[] = [];
    // The SQL already filtered on the guest's consent and the restaurant's
    // pause, but the row was read a moment ago and either can change in that
    // moment. The offer's own state is re-read inside `deliver`. The knob is
    // re-read too: a sequence flipped to text-only mid-window must not keep
    // emailing.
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
                firstName: r.customer.firstName,
                offerDescription: r.offer.description,
                code: r.offer.code,
                offerUrl: `${origin}/offer/${r.offer.token}`,
                expiresAt: r.offer.expiresAt,
                timeZone: r.restaurant.timezone,
                unsubscribeUrl: `${origin}/unsubscribe?token=${r.customer.unsubscribeToken}`,
                contactEmail: r.restaurant.contactEmail ?? undefined,
                postalAddress: r.restaurant.address ?? undefined,
                logoUrl: logoUrl(origin, r.restaurant)
              }),
            reminders,
            now
          )
      });
    }

    // Both legs, in that order, for the same guest: the two channels are
    // separate claims over one offer, so a text still goes out to a guest whose
    // email bounced, and to one who unsubscribed from email but consented to
    // texts (the channels opt out independently — decisions.md §2).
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
                offerDescription: r.offer.description,
                code: r.offer.code,
                offerUrl: `${origin}/offer/${r.offer.token}`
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

  // Review requests first, because the two stages share one budget and the
  // reminder stage is the one that arrives in cohorts: a birthday morning puts
  // a whole day's offers into the window at one instant per timezone (§30
  // removed the larger broadcast flood, not this one), and going first it
  // would spend the run before a single review request went out. Reviews are
  // also the ones with less slack to lose — every one selected here is already
  // a send that should have gone out at the redemption and did not, and it
  // decays by the hour.
  //
  // But going first is not the same as taking everything, which is why a
  // quarter of the run is held back. Redemptions arrive spread out, so the
  // review stage cannot flood the way a cohort does; what it can do is take a
  // *share* of every tick, and the reminder stage has no room for that. The
  // sizing case: a cohort of 2,000 on both channels needs ~2,300 units' worth
  // of the window to drain, against 168 x 72 available — a margin thin enough
  // that a redemption wave skimming a tenth of each tick would push the tail
  // of that cohort past day 7, unsent and unrecorded, which is the exact
  // failure this loop exists to end. Today's cohorts are birthday-sized rather
  // than blast-sized, so the margin is wider, but the reserve is what keeps
  // that true under growth rather than a bet that it stays true.
  //
  // Held back in both currencies, or it is not held back at all: see
  // `REMINDER_RESERVE`. What the reminder stage is actually guaranteed is
  // whichever of the two runs out first — ~15 seconds is ~30 mails at `GAP_MS`,
  // or ~15 guests on both channels, against 42 units' worth of 42 and 14. So the
  // floor is the promise for a texting sequence and the clock is the promise
  // for a mailing one, and neither can be spent by the stage in front.
  await drainStage(
    budget,
    reviewRequests,
    sms,
    () => dueReviewRequests(now, sms),
    reviewRow,
    reviewLimit
  );
  await drainStage(budget, reminders, sms, () => dueReminders(now, sms), reminderRow, reminderLimit);

  // Last, and after both stages, so it sees the window as the run left it.
  // Two indexed counts, once per run rather than per pass.
  //
  // Non-throwing for the same reason the review refresh is: a count that cannot
  // be taken must not fail a run that has already delivered mail. `null` says
  // that happened, rather than reporting a zero nobody measured.
  for (const [kind, summary] of [
    ['reminder', reminders],
    ['review-request', reviewRequests]
  ] as const) {
    try {
      summary.agedOut = await countAgedOut(kind, now);
    } catch (e) {
      summary.agedOut = null;
      console.error(`sequence: could not count ${kind} age-out: ${e instanceof Error ? e.message : e}`);
    }
    // `warn`, not `error`: nothing is broken and nothing failed. The system is
    // working exactly as designed and the design is now too small for the load,
    // which is a different thing to be told and needs to stay filterable from
    // the failures.
    if (summary.agedOut) {
      const hours = Math.round(AGE_OUT_BAND_MS / 3_600_000);
      console.warn(
        `sequence: ${summary.agedOut} ${kind}(s) left the window unsent in the last ${hours}h`
      );
    }
  }

  return { reminders, reviewRequests };
}

/**
 * The review request, sent from the redemption that earned it.
 *
 * This is the stage's real trigger; the hourly window above is its backstop.
 * Staff confirming a code is the one moment the system learns a visit happened,
 * at the instant it happens, and a review is worth most while the guest is
 * still at the table — see decisions.md §29.
 *
 * It runs the *same* legs the hourly pass runs rather than a send of its own.
 * `deliver` and `deliverSms` are already free of the run lifecycle — budget,
 * pacing and the drain loop live in `runLegs` and `drainStage` — and what they
 * hold is the part no second caller may re-derive: claim, re-check, send,
 * settle, and the three rules texting needed that mail did not (§18). The
 * birthday job is what writing that out by hand costs.
 *
 * Two differences from a pass, both deliberate:
 *
 * - **The legs run concurrently, unpaced.** `GAP_MS` protects Resend's per-team
 *   rate from a fifteen-row batch; there is one guest here and a staff phone
 *   waiting on the response, so the two channels go together exactly as the
 *   signup action sends the welcome pair.
 * - **`isEmailConfigured()` is checked here.** `deliver` does not check it, and
 *   the cron gets away with that because `/api/cron/messages` refuses to run at
 *   all without a provider. Nothing refuses this request, and a preview
 *   deployment has no Resend key — so without the guard every preview
 *   redemption would settle a `failed` row, and a `failed` row is a claim: it
 *   would block the backstop from ever sending that guest their request.
 *
 * Never throws. The redemption is already written and already succeeded by the
 * time this is called; a message is not worth 500ing it over.
 */
export async function sendReviewRequestNow(row: Row, origin: string): Promise<void> {
  // Anyone at all may redeem on the demo restaurant — that is the walkthrough
  // (spec §8) — so an inline send there is a button for mailing strangers.
  // Decided here rather than at the call site, so there is one answer, and it
  // matches `dueReviewRequests` excluding demo restaurants from the window.
  if (row.restaurant.isDemo) return;
  // The stage is welcome-only (`STAGE_CAMPAIGN_TYPES`): a birthday or broadcast
  // redemption is a regular already, not the first-visit loop the ask belongs
  // to. Decided here rather than at the call site, so there is one answer, and
  // it matches `dueReviewRequests` filtering on the same types — gating only
  // one of the two paths would let the other reintroduce these sends.
  if (!stageFollows('review-request', row.campaignType)) return;
  if (!canRequestReview(row.restaurant)) return;

  // Nothing reads it, but the legs report into one and the counters are how
  // they say what they did. Discarded with the request.
  const summary = empty();
  const sms: SmsPassState = { exhausted: new Set(), throttled: false };
  // Only `stillEligible` reads this, and for a review request `offerBlocksSend`
  // asks one question of it — whether the offer is redeemed — which no clock
  // decides. It is here to satisfy the shared signature, not to rule on expiry.
  const now = new Date();

  const legs: Array<() => Promise<unknown>> = [];
  const emailOn =
    sendsEmail(row.stageChannels) &&
    canEmail(row.restaurant, row.customer) &&
    isEmailConfigured();
  if (emailOn) {
    legs.push(() =>
      deliver(
        row,
        'review-request',
        (r) => reviewRequestEmailFor(reviewContext(r, origin)),
        summary,
        now
      )
    );
  }
  if (sendsSms(row.stageChannels)) {
    // `deliverSms` re-checks consent, configuration, the number and the budget.
    legs.push(() =>
      deliverSms(
        row,
        'review-request',
        (r) => reviewRequestSmsFor(reviewContext(r, origin)),
        summary,
        now,
        sms
      )
    );
  }

  await Promise.all(
    legs.map(async (leg) => {
      try {
        await leg();
      } catch (e) {
        // `claimMessage` throws on purpose — a claim we could not write is a
        // send we must not make — and `attempt()` swallows it for the same
        // reason a batch does not abandon fourteen guests over one. Here the
        // row simply goes unclaimed, and the hourly backstop picks it up.
        console.error(`review request at redemption: ${e instanceof Error ? e.message : e}`);
      }
    })
  );
}
