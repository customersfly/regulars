import { notInArray } from 'drizzle-orm';
import { STAGE_ORDER, type StageKind } from '#lib/stages.js';
import { restaurant, type Channel } from '#lib/server/db/schema.js';
import {
  deliver,
  sendBudget,
  type DeliveryOutcome,
  type Leg,
  type SendBudget,
} from '#lib/server/delivery.js';
import { configuredChannels, type OpenChannels } from '#lib/server/eligibility.js';
import { errorCode } from '#lib/server/error-code.js';
import { compose } from '#lib/server/messages.js';
import { payRewards } from '#lib/server/referral-rewards.js';
import { dueFor, STAGE_BATCH, STAGES, stillOwed, type StageRow } from '#lib/server/stages.js';

/**
 * The hourly follow-ups: referral rewards first (a promise already made), then each stage in
 * `STAGE_ORDER`, every leg claimed and sent through `deliver`. The welcome is the signup's.
 */

/** What a run did, for the job's log. `stopped` is 1 when the deadline or the call budget cut it short. */
export interface FollowUpCounts extends Record<string, number> {
  due: number;
  sent: number;
  failed: number;
  skipped: number;
  /** Given back (throttle, daily text cap, no provider): still owed, tried next run. */
  unsent: number;
  /** Referral rewards issued. */
  rewards: number;
  /** A stage whose selection threw; the stages behind it still ran. */
  errors: number;
  stopped: number;
}

/**
 * Channels a run stops using after a refusal that would repeat: a provider throttle or a
 * missing provider closes the channel everywhere, a daily text cap closes texts at that
 * restaurant. Legs on a closed channel are left owed, unclaimed.
 */
export class RunState {
  readonly counts: FollowUpCounts = {
    due: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    unsent: 0,
    rewards: 0,
    errors: 0,
    stopped: 0,
  };
  private readonly open = configuredChannels();
  private readonly cappedSms = new Set<string>();

  constructor(
    private readonly deadline: number,
    readonly budget: SendBudget = sendBudget(),
  ) {}

  /** Whether a new send may start: time and provider calls left. Sets `stopped` once it may not. */
  inTime(): boolean {
    if (Date.now() < this.deadline && this.budget.left > 0) return true;
    this.counts.stopped = 1;
    return false;
  }

  sends(channel: Channel, restaurantId: string): boolean {
    if (channel === 'email') return this.open.email;
    return this.open.sms && !this.cappedSms.has(restaurantId);
  }

  /** What is still open, for a selection: texts at a capped restaurant are left out of it. */
  private selectable(): OpenChannels {
    const { email, sms } = this.open;
    if (!sms || this.cappedSms.size === 0) return { email, sms };
    return { email, sms: notInArray(restaurant.id, [...this.cappedSms]) };
  }

  /**
   * Sends to each row `select` finds, until `send` says the run is over. A full page is selected
   * again when a channel closed during it: rows owed only that channel may have filled it, ahead
   * of guests who can still be reached.
   */
  async work<Row>(
    select: (open: OpenChannels) => Promise<Row[]>,
    send: (row: Row) => Promise<boolean>,
  ): Promise<void> {
    let again = true;
    while (again) {
      const before = this.closed();
      const rows = await select(this.selectable());
      this.counts.due += rows.length;
      for (const row of rows) if (!(await send(row))) return;
      again = rows.length === STAGE_BATCH && this.closed() > before;
    }
  }

  private closed(): number {
    return Number(!this.open.email) + Number(!this.open.sms) + this.cappedSms.size;
  }

  /** Counts a leg's outcome and learns what it says about the channel. */
  record(leg: Pick<Leg, 'channel' | 'restaurant'>, outcome: DeliveryOutcome): void {
    if (outcome.status === 'claimed-elsewhere') return;
    this.counts[outcome.status] += 1;
    if (outcome.status !== 'unsent' || outcome.reason === 'paused') return;
    if (outcome.reason === 'capped') this.cappedSms.add(leg.restaurant.id);
    else if (leg.channel === 'email') this.open.email = false;
    else this.open.sms = false;
  }
}

/**
 * Runs the rewards and every stage until `deadline` (epoch ms), after which no new send starts.
 * `origin` is the public origin the links point at.
 */
export async function runFollowUps(options: {
  now: Date;
  origin: string;
  deadline: number;
  budget?: SendBudget;
}): Promise<Record<string, number>> {
  const { now, origin } = options;
  const run = new RunState(options.deadline, options.budget);

  await guarded('referral-reward', run, () => payRewards(now, origin, run));
  for (const kind of STAGE_ORDER) {
    if (!run.inTime()) break;
    await guarded(kind, run, () =>
      run.work(
        (open) => dueFor(kind, now, open),
        (row) => sendStage(kind, row, origin, run),
      ),
    );
  }
  return run.counts;
}

// A selection can throw for a reason its rows never reach; the fault stays in its stage.
async function guarded(name: string, run: RunState, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (e) {
    run.counts.errors += 1;
    console.error(`follow-ups: the ${name} stage failed: ${errorCode(e)}`);
  }
}

/** A leg per channel the row is owed on, each its own claim. False once the deadline passed. */
async function sendStage(
  kind: StageKind,
  row: StageRow,
  origin: string,
  run: RunState,
): Promise<boolean> {
  const stage = STAGES[kind];
  const message = compose(stage.message(row), row.restaurant, row.customer, origin);
  for (const channel of ['email', 'sms'] as const) {
    if (!(channel === 'email' ? row.owesEmail : row.owesSms)) continue;
    if (!run.sends(channel, row.restaurant.id)) continue;
    if (!run.inTime()) return false;
    const leg: Leg = {
      channel,
      kind,
      restaurant: row.restaurant,
      customer: row.customer,
      campaignId: stage.ledgeredUnder(row),
      offerId: row.offer.id,
      message,
      recheck: () => stillOwed(kind, row.offer.id, channel),
    };
    run.record(leg, await deliver(leg, run.budget));
  }
  return true;
}
