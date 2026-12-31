import { and, asc, eq, exists, inArray, lte, ne, notExists, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offerTemplate,
  restaurant,
  type Campaign,
  type Channel,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { deliver, sendBudget, type SendBudget } from '#lib/server/delivery.js';
import { errorCode } from '#lib/server/error-code.js';
import {
  configuredChannels,
  notSentInRun,
  owedColumns,
  owedOn,
  reachableOn,
  sendsAutomations,
  type NotReached,
  type OpenChannels,
} from '#lib/server/eligibility.js';
import { compose, type GuestMessage } from '#lib/server/messages.js';
import { campaignGifts, giftsOf, issueOffer, type GiftTemplate } from '#lib/server/offers.js';
import { enqueueBatch } from '#lib/server/queue.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';

/**
 * A `campaign_run` is one execution of a broadcast or of a day's birthdays. It is worked in
 * batches: each selects guests the run still owes, issues their offer, sends every leg through
 * `deliver` (whose claim on `message_run_claim_uq` makes a repeated batch harmless), and the
 * batch that finds nobody owed closes the run. With the `SENDS` queue a batch re-queues the
 * next; without it the same batches run in a loop.
 */

/**
 * Guests per batch. A guest on both channels is two provider calls, so a batch is at most 40:
 * the default `SENDS_PER_REQUEST`, under the Free plan's 50 subrequests a request.
 */
export const BATCH_SIZE = 20;
/**
 * A batch's clock. Twenty guests at ~300ms a call take 6 to 12 seconds; the margin is for a
 * slow provider, and a batch cut short simply leaves the rest owed for the next.
 */
export const BATCH_BUDGET_MS = 20_000;
/** The pause before a queued run's next batch, so other runs' batches interleave. */
export const BATCH_DELAY_SECONDS = 2;
/**
 * A queued run that stalled (a throttle, the day's text cap, no provider) tries again after 15
 * minutes, since the hourly schedule ships off; once it has sent nothing for a day it stops
 * trying and is left to the hourly job and the operator.
 */
export const STALLED_DELAY_SECONDS = 900;
/** How long a queued retry counts as waiting: a minute short, so its own turn may queue the next. */
const RETRY_WINDOW_SECONDS = STALLED_DELAY_SECONDS - 60;

export type Run = typeof campaignRun.$inferSelect;

/** What one batch did, leg by leg. `unsent` legs were given back and are still owed. */
export interface BatchCounts {
  sent: number;
  failed: number;
  skipped: number;
  unsent: number;
  errors: number;
}

/**
 * `more`: it sent and guests remain (or the request's time or calls ran out). `closed`: nobody
 * is owed and the run is done (or was already). `stopped`: the campaign, run or restaurant may
 * no longer send. `stalled`: guests remain but nothing could go out on any channel (a throttle,
 * the day's text cap, no provider): the run is tried again later rather than spun on.
 */
export type BatchStatus = 'more' | 'closed' | 'stopped' | 'stalled';

export interface BatchResult extends BatchCounts {
  status: BatchStatus;
}

const noCounts = (): BatchCounts => ({ sent: 0, failed: 0, skipped: 0, unsent: 0, errors: 0 });

function add(into: BatchCounts, from: BatchCounts): void {
  for (const key of Object.keys(into) as (keyof BatchCounts)[]) into[key] += from[key];
}

/**
 * The day's run of a daily automation (`campaign_run_day_uq`): created, or the one this day
 * already started. Null once the day's run is done. An earlier day still running is closed
 * first: its guests are not carried over, and it would hold `campaign_run_live_uq`.
 */
export async function openDayRun(
  campaignId: string,
  localDate: string,
  plannedRecipients: () => Promise<number>,
): Promise<Run | null> {
  const today = async () => {
    const [row] = await db()
      .select()
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.localDate, localDate)))
      .limit(1);
    return row;
  };
  const found = await today();
  if (found) return found.status === 'running' ? found : null;

  await db()
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(
      and(
        eq(campaignRun.campaignId, campaignId),
        eq(campaignRun.status, 'running'),
        ne(campaignRun.localDate, localDate),
      ),
    );
  const [created] = await db()
    .insert(campaignRun)
    .values({ campaignId, localDate, plannedRecipients: await plannedRecipients() })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const winner = await today();
  return winner?.status === 'running' ? winner : null;
}

const qb = new QueryBuilder();

/** The birthday automation's claim: nothing on this channel from any of its runs this year. */
function notReachedThisYear(campaignId: string, year: number): NotReached {
  return (channel) =>
    notExists(
      qb
        .select({ one: sql`1` })
        .from(message)
        .innerJoin(campaignRun, eq(campaignRun.id, message.runId))
        .where(
          and(
            eq(message.customerId, customer.id),
            eq(message.channel, channel),
            eq(campaignRun.campaignId, campaignId),
            sql`extract(year from ${campaignRun.localDate}) = ${year}`,
          ),
        ),
    );
}

/** Who a run is for, reached or not, as a `where` over `customer`, and what reaching means. */
export interface RunAudience {
  where: SQL;
  notReached: NotReached;
}

/**
 * A broadcast's audience is the list as it stood when the run started, on a channel it uses.
 * A birthday's is today's birthdays (`local_date`'s month and day, so Feb 29 only in a leap
 * year), each reached at most once a year.
 */
export function runAudience(
  run: Pick<Run, 'id' | 'startedAt' | 'localDate'>,
  from: Pick<Campaign, 'id' | 'type' | 'channels' | 'restaurantId'>,
): RunAudience {
  const base = and(eq(customer.restaurantId, from.restaurantId), reachableOn(from.channels))!;
  if (from.type === 'birthday' && run.localDate) {
    const [year, month, day] = run.localDate.split('-').map(Number);
    return {
      where: and(base, eq(customer.birthdayMonth, month), eq(customer.birthdayDay, day))!,
      notReached: notReachedThisYear(from.id, year),
    };
  }
  return {
    where: and(base, lte(customer.createdAt, run.startedAt))!,
    notReached: notSentInRun(run.id),
  };
}

/** The channels this campaign uses that have a provider: the only ones a batch may claim on. */
function openFor(channels: Campaign['channels']): OpenChannels {
  const configured = configuredChannels();
  return {
    email: sendsEmail(channels) && configured.email,
    sms: sendsSms(channels) && configured.sms,
  };
}

interface RunContext {
  run: Run;
  campaign: Campaign;
  restaurant: Restaurant;
}

async function loadRun(runId: string): Promise<RunContext | undefined> {
  const [row] = await db()
    .select({ run: campaignRun, campaign, restaurant })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .where(eq(campaignRun.id, runId))
    .limit(1);
  return row;
}

/** Whether the run may still send: checked at the start of every batch, so a stop takes effect there. */
function maySend({ campaign: c, restaurant: r }: RunContext): boolean {
  const live = c.type === 'broadcast' ? c.status === 'sending' : c.status === 'active';
  return live && sendsAutomations(r);
}

/** The gift each guest's offer is issued with: none for an announcement. */
async function plannedGift(c: Campaign): Promise<GiftTemplate | null | undefined> {
  if (c.type === 'broadcast') {
    if (!c.templateId) return null;
    const [template] = await db()
      .select({
        id: offerTemplate.id,
        position: offerTemplate.position,
        description: offerTemplate.description,
        promoCode: offerTemplate.promoCode,
        orderingUrl: offerTemplate.orderingUrl,
      })
      .from(offerTemplate)
      .where(eq(offerTemplate.id, c.templateId));
    return template;
  }
  // A birthday sends the first live gift of its set, as the owner's page lists it.
  return (await campaignGifts(c.id))[0];
}

/**
 * What a request lends the batches it runs: the links' origin, its clock, its provider calls,
 * and the channels it found closed (a throttle, the day's text cap), which the request's later
 * batches leave alone.
 */
export interface Pass {
  origin: string;
  deadline: number;
  budget?: SendBudget;
  closed?: Set<Channel>;
}

/**
 * Sends one batch of a run, until `deadline` or the budget at the latest. Never throws for one
 * guest: their error is counted and the rest go on. Deliver's claim is what makes a batch safe
 * to repeat, so a redelivered queue message or two overlapping drivers send each leg once.
 */
export async function sendBatch(runId: string, pass: Pass): Promise<BatchResult> {
  const { origin, deadline } = pass;
  const budget = pass.budget ?? sendBudget();
  const closed = pass.closed ?? new Set<Channel>();
  const counts = noCounts();
  const context = await loadRun(runId);
  if (!context || context.run.status !== 'running') return { status: 'closed', ...counts };
  if (!maySend(context)) return { status: 'stopped', ...counts };
  const { run, campaign: c, restaurant: r } = context;

  const open = openFor(c.channels);
  // With no provider at all nobody reads as owed, which would close the run on the guests left.
  if (!open.email && !open.sms) return { status: 'stalled', ...counts };
  for (const channel of closed) open[channel] = false;
  const audience = runAudience(run, c);
  const gift = await plannedGift(c);
  // A birthday with every gift retired has nothing to give; it waits for the owner.
  if (gift === undefined) return { status: 'stalled', ...counts };
  const copy = { subject: c.subject ?? '', body: c.body ?? '', smsBody: c.smsBody ?? '' };

  let room = BATCH_SIZE;
  // Selected again once a channel closes, so guests owed only that channel cannot hold back
  // the guests behind them who are owed the other.
  selecting: while (room > 0 && (open.email || open.sms)) {
    const before = { ...open };
    const rows = await db()
      .select({
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        unsubscribeToken: customer.unsubscribeToken,
        ...owedColumns(c.channels, audience.notReached),
      })
      .from(customer)
      .where(and(audience.where, owedOn(c.channels, audience.notReached, open)))
      .orderBy(asc(customer.createdAt), asc(customer.id))
      .limit(room);

    for (const guest of rows) {
      if (Date.now() >= deadline || budget.left <= 0) break selecting;
      const legs = (['email', 'sms'] as const).filter(
        (channel) => open[channel] && (channel === 'email' ? guest.owesEmail : guest.owesSms),
      );
      // Owed only on a channel that closed since the select: no offer, no claim.
      if (legs.length === 0) continue;
      room -= 1;
      try {
        // Issued before the claim: a crash between the two leaves an offer the next batch adopts.
        let offerId: string | null = null;
        let said: GuestMessage;
        if (gift) {
          const { offer } = await issueOffer(db(), {
            restaurantId: r.id,
            customerId: guest.id,
            campaignId: c.id,
            runId: run.id,
            templates: [gift],
          });
          offerId = offer.id;
          // The offer's own snapshot: an adopted offer keeps the words it was issued with.
          const [issued] = await giftsOf(offer.id);
          said =
            c.type === 'birthday'
              ? { kind: 'birthday', token: offer.token, gift: issued }
              : { kind: 'broadcast', copy, offer: { token: offer.token, gift: issued } };
        } else {
          said = { kind: 'broadcast', copy, offer: null };
        }
        const composed = compose(said, r, guest, origin);
        for (const channel of legs) {
          if (!open[channel] || budget.left <= 0) continue;
          const outcome = await deliver(
            {
              channel,
              kind: said.kind,
              restaurant: r,
              customer: guest,
              campaignId: c.id,
              offerId,
              runId: run.id,
              message: composed,
            },
            budget,
          );
          if (outcome.status === 'claimed-elsewhere') continue;
          counts[outcome.status] += 1;
          // A refusal that would repeat closes the channel for the rest of the request.
          if (outcome.status === 'unsent') {
            open[channel] = false;
            closed.add(channel);
          }
        }
      } catch (e) {
        counts.errors += 1;
        console.error(`runs: ${run.id}/${guest.id} failed: ${errorCode(e)}`);
      }
    }
    if (open.email === before.email && open.sms === before.sms) break;
  }

  if (await closeRun(context, audience)) return { status: 'closed', ...counts };
  const progressed = counts.sent + counts.failed + counts.skipped > 0;
  return { status: progressed ? 'more' : 'stalled', ...counts };
}

/**
 * Closes the run once nobody is owed on a channel with a provider and no claim is in flight,
 * and marks a broadcast sent in the same statement, so no crash leaves one `sending` behind a
 * finished run. The compare-and-set on `status = 'running'` makes one caller the winner; a
 * birthday's campaign is `active` and the second update leaves it alone.
 */
async function closeRun({ run, campaign: c }: RunContext, audience: RunAudience): Promise<boolean> {
  const nobodyOwed = notExists(
    qb
      .select({ one: sql`1` })
      .from(customer)
      .where(and(audience.where, owedOn(c.channels, audience.notReached, openFor(c.channels)))),
  );
  const inFlight = exists(
    qb
      .select({ one: sql`1` })
      .from(message)
      .where(and(eq(message.runId, run.id), eq(message.status, 'pending'))),
  );
  const [row] = await db().execute<{ n: number }>(
    sql`
      with closed as (
        update ${campaignRun} set "status" = 'done', "finished_at" = now()
        where ${campaignRun.id} = ${run.id} and ${campaignRun.status} = 'running'
          and ${nobodyOwed} and not ${inFlight}
        returning "campaign_id"
      ), sent as (
        update ${campaign} set "status" = 'sent', "sent_at" = now()
        from closed where ${campaign.id} = closed."campaign_id" and ${campaign.status} = 'sending'
      )
      select count(*)::int as "n" from closed
    `,
    'objects',
  );
  return row.n > 0;
}

/** A run's progress, all queued or as far as `deadline` and the budget allowed when sent inline. */
export interface DriveResult extends BatchCounts {
  status: BatchStatus | 'queued';
}

/**
 * Starts a run moving: with the `SENDS` queue, its first batch is queued and the consumer
 * carries it from there; without, batches run here until the run is done, stuck or out of
 * time or calls, and the hourly job carries on with what is left. A queue that refuses the
 * first batch must not strand a campaign already marked `sending`: batches run here too, and
 * the queue is asked again for what is left.
 */
export async function driveRun(runId: string, pass: Pass): Promise<DriveResult> {
  let refused = false;
  try {
    if (await enqueueBatch(runId)) return { status: 'queued', ...noCounts() };
  } catch (e) {
    refused = true;
    console.error(`runs: could not queue ${runId}, sending inline: ${errorCode(e)}`);
  }
  const { origin, deadline, budget = sendBudget(), closed = new Set<Channel>() } = pass;
  const totals = noCounts();
  let status: BatchStatus = 'more';
  while (status === 'more' && Date.now() < deadline && budget.left > 0) {
    const batch = await sendBatch(runId, { origin, deadline, budget, closed });
    add(totals, batch);
    status = batch.status;
  }
  if (refused) {
    try {
      if (await queueNext(runId, status)) return { status: 'queued', ...totals };
    } catch (e) {
      console.error(`runs: could not queue the rest of ${runId}: ${errorCode(e)}`);
    }
  }
  return { status, ...totals };
}

/**
 * The queue consumer's step: one batch, then the next queued if guests remain. A stalled run
 * is queued again after `STALLED_DELAY_SECONDS` while it has sent within the last day.
 */
export async function stepRun(runId: string, origin: string): Promise<BatchResult> {
  const batch = await sendBatch(runId, { origin, deadline: Date.now() + BATCH_BUDGET_MS });
  await queueNext(runId, batch.status);
  return batch;
}

/**
 * Queues what should follow a batch that ended in `status`, and says whether it did. A stalled
 * run keeps one retry waiting: the hourly job and a resume queue batches of their own, and each
 * that stalled would otherwise start another 15-minute chain beside the first.
 */
async function queueNext(runId: string, status: BatchStatus): Promise<boolean> {
  if (status === 'more') return enqueueBatch(runId, BATCH_DELAY_SECONDS);
  if (status !== 'stalled' || !(await movedToday(runId))) return false;
  const waiting = [`run-retry:${runId}`, 1, RETRY_WINDOW_SECONDS] as const;
  if (!(await consumeRateLimit(...waiting, false))) return false;
  // Charged once it is queued, so a queue that refuses leaves the next attempt free to try.
  const queued = await enqueueBatch(runId, STALLED_DELAY_SECONDS);
  if (queued) await consumeRateLimit(...waiting);
  return queued;
}

/** Whether a running run sent anything, or started, within the last day. */
async function movedToday(runId: string): Promise<boolean> {
  const [row] = await db()
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .where(
      and(
        eq(campaignRun.id, runId),
        eq(campaignRun.status, 'running'),
        sql`coalesce((select max(${message.createdAt}) from ${message} where ${message.runId} = ${campaignRun.id}), ${campaignRun.startedAt}) > now() - interval '1 day'`,
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Drives a restaurant's sending broadcasts again once it is resumed: a pause stopped their
 * batches, and nothing else restarts them before the hourly job.
 */
export async function resumeRuns(
  restaurantId: string,
  { origin, deadline }: { origin: string; deadline: number },
): Promise<void> {
  const live = await db()
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .where(
      and(
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'sending'),
        eq(campaignRun.status, 'running'),
      ),
    );
  const budget = sendBudget();
  for (const { id } of live) {
    if (Date.now() >= deadline || budget.left <= 0) break;
    await driveRun(id, { origin, deadline, budget });
  }
}

/** A run as the campaign screens show it, from the ledger. Message counts, both channels. */
export interface RunCounts {
  /** Guests with any settled row in the run. */
  reached: number;
  sent: number;
  failed: number;
  skipped: number;
  pending: number;
}

/** The ledger's counts for each run, keyed by run id; a run with no rows is absent. */
export async function runCounts(runIds: string[]): Promise<Map<string, RunCounts>> {
  if (runIds.length === 0) return new Map();
  const rows = await db()
    .select({
      runId: sql<string>`${message.runId}`,
      reached: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} <> 'pending')::int`,
      sent: sql<number>`count(*) filter (where ${message.status} = 'sent')::int`,
      failed: sql<number>`count(*) filter (where ${message.status} = 'failed')::int`,
      skipped: sql<number>`count(*) filter (where ${message.status} = 'skipped')::int`,
      pending: sql<number>`count(*) filter (where ${message.status} = 'pending')::int`,
    })
    .from(message)
    .where(inArray(message.runId, runIds))
    .groupBy(message.runId);
  return new Map(rows.map(({ runId, ...counts }) => [runId, counts]));
}

/**
 * Guests a running run still owes, the countdown on its page: on a channel with a provider, or on
 * any while there is none and the run waits for one.
 */
export async function owedCount(runId: string): Promise<number> {
  const context = await loadRun(runId);
  if (!context || context.run.status !== 'running') return 0;
  const audience = runAudience(context.run, context.campaign);
  const { channels } = context.campaign;
  const open = openFor(channels);
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(customer)
    .where(
      and(
        audience.where,
        owedOn(channels, audience.notReached, open.email || open.sms ? open : undefined),
      ),
    );
  return row.n;
}
