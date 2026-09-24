import { eq } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import { deliver, Pacer, scheduledLedger, sendBudget, type LegOutcome } from './delivery';
import { isEmailConfigured, type EmailMessage } from './email/resend';
import type { ScheduledKind } from './ledger';
import { compose } from './messages';
import { GAP_MS, Pass, UNIT, type StageLimit } from './pass';
import { emptyRewards, runReferralRewards, type RewardSummary } from './referral-rewards';
import { canEmail, canSms, offerBlocksSend, sendsEmail, sendsSms } from './sending';
import { toE164 } from './sms/phone';
import { isSmsConfigured, type SmsMessage } from './sms/twilio';
import {
  AGE_OUT_BAND_MS,
  countAgedOut,
  dueFor,
  SEQUENCE_PAGE,
  STAGES,
  type StageRow
} from './stages';

/**
 * The hourly run of the message sequence: the referral rewards, then each
 * follow-up stage (`stages.ts`) drained across pages rather than sent as one
 * fixed batch, all spending from one `Pass`. The welcome send lives in the
 * signup action.
 */

/**
 * Wall-clock stop for every stage together. The sum with the review refresh
 * is written out in `api/cron/messages/+server.ts`; raise this without
 * redoing it there and the ceiling stops meaning anything.
 */
export const SEQUENCE_DEADLINE_MS = 60_000;

/**
 * What one run may spend (`UNIT`). Sized to bite just before the clock: 168
 * units is 56 both-channel guests, 56 paced pairs of legs in
 * `SEQUENCE_DEADLINE_MS`.
 */
export const SEQUENCE_BUDGET = 168;

/**
 * The order the run works in, and what each part must leave the ones behind
 * it. Rewards first: a promise already made, and few of them, so they may take
 * at most a quarter of the run. Invites next, in the slot the review request
 * used to have to itself, leaving most of the run behind them. Review requests
 * before reminders, which arrive in cohorts (a birthday morning lands a day's
 * offers at once) and would otherwise spend the run first; a quarter is held
 * back for the reminders all the same. Each reserve applies to units and time.
 */
const REWARD_SHARE = 0.25;
const RESERVES: [ScheduledKind, number][] = [
  ['referral-invite', 0.4],
  ['review-request', 0.25],
  ['reminder', 0]
];

export interface RunSummary {
  /**
   * Rows selected, summed over pages; a row a page could not progress is
   * selected and counted again. `claimed` counts each row once.
   */
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  /** Texts, counted apart from emails. */
  sentSms: number;
  failedSms: number;
  /** Claimed, then settled without a send: an opt-out, an unusable number, a re-check. */
  skipped: number;
  /** Rows abandoned because something threw. The rest of the run continues. */
  errors: number;
  /** The stage ended with work left: budget, deadline, or a page it could not progress. */
  stopped: boolean;
  /**
   * A provider refused on its own rate limit. `stopped` cannot report this: a
   * throttled pass stops selecting what that provider is owed, so the stage
   * finishes clean while those guests are still owed it.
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

/**
 * Whether the offer still deserves this stage, read fresh: a guest can engage
 * between the select and this row's send. The rule lives in sending.ts, shared
 * with the admin retry path.
 */
async function stillEligible(offerId: string, kind: ScheduledKind) {
  const [fresh] = await db
    .select({ clickedAt: offer.clickedAt, redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  return fresh ? offerBlocksSend(kind, fresh) === null : false;
}

/** Counts one leg's outcome into its stage's summary and the pass's provider state. */
function tally(
  summary: RunSummary,
  pass: Pass,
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

/** One stage's working state for a run. */
interface StageRun {
  kind: ScheduledKind;
  summary: RunSummary;
  limit: StageLimit;
}

/** One channel's attempt at one row, and the most it can cost. */
interface Leg {
  max: number;
  run: () => Promise<number>;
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

/** Where one leg is ledgered: under the stage's own campaign for the row. */
function ledgerFor(kind: ScheduledKind, row: StageRow, channel: 'email' | 'sms') {
  return scheduledLedger({
    channel,
    kind,
    restaurantId: row.restaurant.id,
    customerId: row.customer.id,
    campaignId: STAGES[kind].ledgeredUnder(row),
    offerId: row.offer.id
  });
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
  const pass = new Pass({
    units: opts.budgetUnits ?? SEQUENCE_BUDGET,
    spanMs: opts.deadlineMs ?? SEQUENCE_DEADLINE_MS
  });
  const pacer = new Pacer(GAP_MS);
  const runs = RESERVES.map(([kind, reserve]): StageRun => ({
    kind,
    summary: empty(),
    limit: pass.leaving(reserve)
  }));

  /** One row's email, and what it cost the run. */
  async function emailLeg(stage: StageRun, row: StageRow, render: () => EmailMessage) {
    // Recorded per stage as well as per run, or a stage inheriting the flag
    // would finish looking untroubled.
    if (pass.emailThrottled) {
      stage.summary.throttled = true;
      return 0;
    }
    if (!isEmailConfigured()) return 0;
    const outcome = await deliver({
      channel: 'email',
      to: row.customer.email,
      render,
      ledger: ledgerFor(stage.kind, row, 'email'),
      recheck: () => stillEligible(row.offer.id, stage.kind),
      pacer
    });
    tally(stage.summary, pass, 'email', row.restaurant.id, outcome);
    return outcome.status === 'lost-claim' ? 0 : UNIT.email;
  }

  /** The same stage by text. */
  async function smsLeg(stage: StageRun, row: StageRow, render: () => SmsMessage) {
    if (pass.smsThrottled) {
      stage.summary.throttled = true;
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
      ledger: ledgerFor(stage.kind, row, 'sms'),
      recheck: () => stillEligible(row.offer.id, stage.kind),
      pacer
    });
    tally(stage.summary, pass, 'sms', row.restaurant.id, outcome);
    if (outcome.status === 'no-budget') return 0;
    // A lost claim on an undialable number never touched the budget.
    if (outcome.status === 'lost-claim') return toE164(row.customer.phone) ? UNIT.sms : 0;
    // A claim and a settle, and none of the budget upserts.
    if (outcome.status === 'skipped' && outcome.reason === 'unusable-number') return UNIT.email;
    return UNIT.sms;
  }

  /**
   * One row: its legs on the channels its stage sends, in order, charged as
   * they go. Separate claims over one offer, so a text still goes to a guest
   * whose email bounced or who opted out of email alone. Consent, pause, the
   * channel switch and the stage's own conditions are re-checked off the row:
   * any can change between the select and the send. False only when the row
   * ran out of room; stopping between legs costs nothing, since an unclaimed
   * text is still owed.
   */
  async function processRow(stage: StageRun, row: StageRow): Promise<boolean> {
    // Nothing owed rather than nothing affordable, so the stage carries on.
    if (!STAGES[stage.kind].stillApplies(row)) return true;

    const render = compose(STAGES[stage.kind].message(row), row.restaurant, row.customer, origin);
    const legs: Leg[] = [];
    if (sendsEmail(row.stageChannels) && canEmail(row.restaurant, row.customer)) {
      legs.push({ max: UNIT.email, run: () => emailLeg(stage, row, render.email) });
    }
    if (sendsSms(row.stageChannels)) {
      legs.push({ max: UNIT.sms, run: () => smsLeg(stage, row, render.sms) });
    }

    for (const leg of legs) {
      // Against the pacer's next slot, not the clock: a leg that must wait past
      // the limit would start its send after the stage handed over.
      if (!pass.affords(stage.limit, leg.max, pacer.readyAt())) return false;
      pass.charge(await attempt(stage.summary, leg.run));
    }
    return true;
  }

  /**
   * One stage, drained page by page until the window is empty or the stage's
   * share runs out. Each page sees strictly less than the last (a claim refuses
   * a stage with any row, and settled rows are no longer owed); the stops below
   * add the guarantee that every page moves, or a page that cannot progress is
   * re-queried until the deadline.
   */
  async function drain(stage: StageRun): Promise<void> {
    const { summary, limit } = stage;
    for (;;) {
      if (pass.spent(limit)) {
        summary.stopped = true;
        return;
      }

      const rows = await dueFor(stage.kind, now, pass);
      summary.due += rows.length;
      if (rows.length === 0) return;

      const claimedBefore = summary.claimed;
      const learnedBefore = pass.learned();
      for (const row of rows) {
        if (pass.spent(limit) || !(await processRow(stage, row))) {
          summary.stopped = true;
          return;
        }
      }

      // A short page is the window's tail.
      if (rows.length < SEQUENCE_PAGE) return;

      // Nothing claimed off a full page and nothing learned: the next page would
      // be the same rows. A page that claimed nothing still moves the run on if
      // it narrowed the query (a throttle drops its channel, an exhausted
      // restaurant its rows), and every such fact is monotonic. A throttle alone
      // never ends the drain: it is per run, and stopping on it let one
      // restaurant's 429 end the email drain for every restaurant.
      if (summary.claimed === claimedBefore && pass.learned() === learnedBefore) {
        summary.stopped = true;
        return;
      }
    }
  }

  /**
   * A stage's selection can throw for a reason its rows never reach (an
   * unusable timezone in the invite's hours is one). Kept to that stage: the
   * ones behind it still get their pass, and the fault is counted where it happened.
   */
  const guarded = async (name: string, errors: { errors: number }, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      errors.errors++;
      console.error(`sequence: ${name} stage failed: ${e instanceof Error ? e.message : e}`);
    }
  };

  let rewards = emptyRewards();
  await guarded('referral-reward', rewards, async () => {
    rewards = await runReferralRewards(origin, now, pass, pass.leaving(1 - REWARD_SHARE));
  });
  for (const stage of runs) {
    await guarded(stage.kind, stage.summary, () => drain(stage));
  }

  // After every stage, so it sees the window as the run left it. Non-throwing:
  // a count that cannot be taken must not fail a run that has delivered mail.
  for (const { kind, summary } of runs) {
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

  const summaryOf = (kind: ScheduledKind) => runs.find((r) => r.kind === kind)!.summary;
  return {
    reminders: summaryOf('reminder'),
    reviewRequests: summaryOf('review-request'),
    referralInvites: summaryOf('referral-invite'),
    rewards
  };
}
