import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import { claimLedger, sendBudget, type Channel, type ScheduledKind } from './delivery';
import { compose } from './messages';
import { emptyStage, Pass, type StageSummary } from './pass';
import { runReferralRewards, type RewardSummary } from './referral-rewards';
import { offerAwaits } from './sending';
import {
  AGE_OUT_BAND_HOURS,
  countAgedOut,
  dueFor,
  SEQUENCE_PAGE,
  STAGES,
  type StageRow
} from './stages';
import { logError } from './log';

/**
 * The hourly run of the message sequence: the referral rewards, then each
 * follow-up stage (`stages.ts`) drained page by page, all under one `Pass`
 * bounded by its clock. The welcome is sent at signup, by `enrollment.ts`.
 * See docs/decisions.md, "The reminder window is three days wide".
 */

/**
 * Wall-clock stop for every stage together. The sum with the review refresh
 * is written out in `api/cron/messages/+server.ts`; raise this without
 * redoing it there and the ceiling stops meaning anything.
 */
const SEQUENCE_DEADLINE_MS = 60_000;

/**
 * The order the pass works in, and the share of its clock each part must
 * leave the ones behind it. Rewards first: a promise already made, and few of
 * them, so they may take at most a quarter. Invites next, leaving most of the
 * pass behind them. Review requests before reminders, which arrive in cohorts
 * (a birthday morning lands a day's offers at once) and would otherwise spend
 * the pass first; a quarter is held back for the reminders all the same.
 */
const REWARD_SHARE = 0.25;
const RESERVES: [ScheduledKind, number][] = [
  ['referral-invite', 0.4],
  ['review-request', 0.25],
  ['reminder', 0]
];

export interface StageResult extends StageSummary {
  /**
   * Offers that left this stage's window still owed it (`countAgedOut`).
   * `null` means the count itself failed, not zero.
   */
  agedOut: number | null;
}

/**
 * Runs every stage. `origin` builds the links in the mail, so it must be the
 * public origin, not the cron caller's request. `opts` exists for the tests:
 * a shorter clock, and a smaller page so a page boundary needs few rows.
 */
export async function runSequence(
  origin: string,
  now = new Date(),
  opts: { deadlineMs?: number; page?: number } = {}
): Promise<{
  reminders: StageResult;
  reviewRequests: StageResult;
  referralInvites: StageResult;
  rewards: RewardSummary;
}> {
  const pass = new Pass(opts.deadlineMs ?? SEQUENCE_DEADLINE_MS);
  const page = opts.page ?? SEQUENCE_PAGE;

  /** Whether the offer still deserves the stage, read fresh: a guest can use their gift between the select and the send. */
  const stillAwaits = async (offerId: string, kind: ScheduledKind) => {
    const [row] = await db
      .select({ id: offer.id })
      .from(offer)
      .where(and(eq(offer.id, offerId), offerAwaits(kind)))
      .limit(1);
    return row !== undefined;
  };

  /**
   * One row: a leg per channel it is owed on, each its own claim over the
   * offer, so a text still goes to a guest whose email bounced. False when the
   * stage's clock ran out; an unclaimed text is still owed, so stopping
   * between legs costs nothing.
   */
  async function processRow(
    kind: ScheduledKind,
    row: StageRow,
    summary: StageSummary,
    until: number
  ): Promise<boolean> {
    const stage = STAGES[kind];
    const restaurantId = row.restaurant.id;
    const render = compose(stage.message(row), row.restaurant, row.customer, origin);
    const ledger = (channel: Channel) =>
      claimLedger({
        channel,
        kind,
        restaurantId,
        customerId: row.customer.id,
        campaignId: stage.ledgeredUnder(row),
        offerId: row.offer.id
      });
    const recheck = () => stillAwaits(row.offer.id, kind);

    if (row.owesEmail) {
      const inTime = await pass.send(summary, until, restaurantId, {
        channel: 'email',
        to: row.customer.email,
        render: render.email,
        ledger: ledger('email'),
        recheck
      });
      if (!inTime) return false;
    }
    if (row.owesSms) {
      return pass.send(summary, until, restaurantId, {
        channel: 'sms',
        phone: row.customer.phone,
        customerId: row.customer.id,
        budget: sendBudget(restaurantId),
        render: render.sms,
        ledger: ledger('sms'),
        recheck
      });
    }
    return true;
  }

  /**
   * One stage, drained page by page until its window is empty or its clock
   * runs out. Each page sees strictly less than the last (a claim refuses a
   * stage with any row, and settled rows are no longer owed); the last stop
   * below guarantees every page moves, or a page that cannot progress (every
   * row throwing, say) is re-queried until the deadline.
   */
  async function drain(kind: ScheduledKind, summary: StageSummary, until: number) {
    for (;;) {
      if (!pass.before(until)) {
        summary.stopped = true;
        return;
      }

      const rows = await dueFor(kind, now, pass.open(), page);
      summary.due += rows.length;
      if (rows.length === 0) return;

      const claimedBefore = summary.claimed;
      const learnedBefore = pass.learned();
      for (const row of rows) {
        if (!(await processRow(kind, row, summary, until))) {
          summary.stopped = true;
          return;
        }
      }

      // A short page is the window's tail.
      if (rows.length < page) return;

      // Nothing claimed off a full page and nothing learned: the next page would
      // be the same rows. A page that claimed nothing still moves the pass on if
      // it narrowed the query (a throttle drops its channel, an exhausted
      // restaurant its rows), and every such fact is monotonic. A throttle alone
      // never ends the drain: stopping on it let one restaurant's 429 end the
      // email drain for every restaurant.
      if (summary.claimed === claimedBefore && pass.learned() === learnedBefore) {
        summary.stopped = true;
        return;
      }
    }
  }

  /**
   * A part's selection can throw for a reason its rows never reach (an
   * unusable timezone in the invite's hours is one). Kept to that part: the
   * ones behind it still get their share, and the fault is counted where it happened.
   */
  async function guarded(name: string, summary: StageSummary, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (e) {
      summary.errors++;
      logError(`sequence: ${name} stage failed`, e);
    }
  }

  let rewards: RewardSummary = { ...emptyStage(), issued: 0, capped: 0 };
  await guarded('referral-reward', rewards, async () => {
    rewards = await runReferralRewards(origin, now, pass, pass.leaving(1 - REWARD_SHARE), page);
  });

  const fresh = (): StageResult => ({ ...emptyStage(), agedOut: 0 });
  const stages: Record<ScheduledKind, StageResult> = {
    'referral-invite': fresh(),
    'review-request': fresh(),
    reminder: fresh()
  };
  for (const [kind, reserve] of RESERVES) {
    await guarded(kind, stages[kind], () => drain(kind, stages[kind], pass.leaving(reserve)));
  }

  // After every stage, so it sees the window as the pass left it. Non-throwing:
  // a count that cannot be taken must not fail a run that has delivered mail.
  for (const [kind] of RESERVES) {
    const summary = stages[kind];
    try {
      summary.agedOut = await countAgedOut(kind, now);
    } catch (e) {
      summary.agedOut = null;
      logError(`sequence: could not count ${kind} age-out`, e);
    }
    // `warn`, not `error`: nothing failed; the design is too small for the load.
    if (summary.agedOut) {
      console.warn(
        `sequence: ${summary.agedOut} ${kind}(s) left the window unsent in the last ${AGE_OUT_BAND_HOURS}h`
      );
    }
  }

  return {
    reminders: stages.reminder,
    reviewRequests: stages['review-request'],
    referralInvites: stages['referral-invite'],
    rewards
  };
}
