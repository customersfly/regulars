import { and, asc, eq, isNull, lt, lte, sql } from 'drizzle-orm';
import { broadcastPerMinute } from '$lib/constants';
import { countRecipients, ensureRun, owedByRun, type LiveRun } from './broadcasts';
import { db } from './db';
import { emptyFanOut, fanOutRun, recipientColumns, type FanOutResult } from './fan-out';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { sendsEmail, sendsSms } from './sending';
import { logError } from './log';

// Draining broadcast runs, a batch a minute. The claim (`message.runId`) is
// what makes a tick safe to run twice at once and to resume after a crash. The
// run lifecycle is described in docs/decisions.md, "A broadcast is a campaign_run".

/**
 * Runs drained per tick, oldest first. Two so a second restaurant's broadcast
 * starts now rather than after the first finishes; they share one deadline.
 */
const MAX_RUNS_PER_TICK = 2;

/**
 * Wall-clock stop, inside Cloudflare's ~100s edge timeout and the one-minute
 * cron interval. On a slow day the batch shortens and resumes next tick rather
 * than being cut off mid-send with claims dangling.
 */
const DRAIN_DEADLINE_MS = 45_000;

/** A claim older than this was abandoned by a Worker that died mid-send. */
export const STALE_PENDING_MINUTES = 15;

export interface DrainSummary extends FanOutResult {
  campaignId: string;
  runId: string;
}

export interface BroadcastTickSummary {
  promoted: number;
  swept: number;
  /**
   * Crashed two-step transitions completed here: a finished run whose campaign
   * never flipped to `sent`, and a cancelled campaign whose run stayed `running`.
   */
  repaired: number;
  runs: DrainSummary[];
}

/**
 * Settles claims left behind by an invocation that died between claiming and
 * settling. Deliberately not scoped to broadcast claims: a stuck reminder or
 * review-request has no other sweeper, and `failed` puts it in the admin retry
 * worklist. Fifteen minutes is far past the deadline, so a live send is never caught.
 */
async function sweepStale(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_PENDING_MINUTES * 60_000);
  const swept = await db
    .update(message)
    .set({ status: 'failed', error: 'abandoned mid-send' })
    .where(and(eq(message.status, 'pending'), lt(message.createdAt, cutoff)))
    .returning({ id: message.id });
  return swept.length;
}

/** Moves due schedules to `sending`. One statement, so a concurrent tick matches nothing. */
export async function promoteScheduled(now: Date): Promise<number> {
  const promoted = await db
    .update(campaign)
    .set({ status: 'sending' })
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'scheduled'),
        lte(campaign.scheduledFor, now)
      )
    )
    .returning({ id: campaign.id });
  return promoted.length;
}

/**
 * Completes a cancel that crashed between `cancelBroadcast`'s two updates (no
 * transaction behind them). A run left `running` under a cancelled campaign
 * would block any future run through `campaign_run_live_uq`. Returns how many
 * it completed.
 */
async function repairCrashedCancels(): Promise<number> {
  const stuck = await db
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'cancelled'),
        eq(campaignRun.status, 'running')
      )
    );

  for (const run of stuck) {
    await db
      .update(campaignRun)
      .set({ status: 'cancelled', finishedAt: new Date() })
      .where(and(eq(campaignRun.id, run.id), eq(campaignRun.status, 'running')));
    console.warn(`broadcast: completed a crashed cancel for run ${run.id}`);
  }
  return stuck.length;
}

/**
 * Completes a flip that crashed between the run's `done` and the campaign's
 * `sent`: a `sending` campaign with no live run but a finished one. True when
 * it found one. Creating a run instead would mail an announcement's whole list twice.
 */
async function repairCrashedFlip(campaignId: string): Promise<boolean> {
  const [finished] = await db
    .select({ finishedAt: campaignRun.finishedAt })
    .from(campaignRun)
    .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.status, 'done')))
    .limit(1);
  if (!finished) return false;

  await db
    .update(campaign)
    .set({ status: 'sent', sentAt: finished.finishedAt ?? new Date() })
    .where(and(eq(campaign.id, campaignId), eq(campaign.status, 'sending')));
  console.warn(`broadcast: completed a crashed flip for ${campaignId}`);
  return true;
}

/** Broadcasts with work outstanding, longest-waiting first, with their live run if they have one. */
export async function campaignsNeedingDrain(limit: number) {
  return (
    db
      .select({
        campaignId: campaign.id,
        restaurantId: campaign.restaurantId,
        // The planned count must be measured by the same rule the drain sends by.
        channels: campaign.channels,
        // Null for a campaign with no live run: the left join matched nothing.
        run: { id: campaignRun.id, startedAt: campaignRun.startedAt }
      })
      .from(campaign)
      .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
      .leftJoin(
        campaignRun,
        and(eq(campaignRun.campaignId, campaign.id), eq(campaignRun.status, 'running'))
      )
      .where(
        and(
          eq(campaign.type, 'broadcast'),
          eq(campaign.status, 'sending'),
          // The demo collects real signups from the marketing site and must never blast them.
          eq(restaurant.isDemo, false),
          // A restaurant paused mid-drain should stop being selected, not merely stop being sent to.
          isNull(restaurant.pausedAt)
        )
      )
      // NULLS FIRST is load-bearing: a campaign with no run yet would otherwise sort
      // behind long-running broadcasts on every tick and never start.
      .orderBy(sql`${campaignRun.startedAt} asc nulls first`)
      .limit(limit)
  );
}

type DrainWork = Awaited<ReturnType<typeof campaignsNeedingDrain>>[number];

/**
 * The next recipients this run has not reached, oldest signup first. The
 * audience is frozen at `startedAt`; the claim anti-join is the only thing
 * that drops a recipient, never offer state, so a refunded claim is re-selected
 * still holding this run's offer.
 */
function dueRecipients(restaurantId: string, run: LiveRun, limit: number, channels: string) {
  return db
    .select(recipientColumns)
    .from(customer)
    .where(owedByRun(restaurantId, run, channels))
    .orderBy(asc(customer.createdAt))
    .limit(limit);
}

/** Everything one run's batch needs, read once rather than per recipient. */
async function loadContext(campaignId: string) {
  const [row] = await db
    .select({ c: campaign, r: restaurant, t: offerTemplate })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .leftJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(eq(campaign.id, campaignId))
    .limit(1);
  return row;
}

/**
 * Whether this run may still send. Campaign leaving `sending`, run leaving
 * `running`, or the restaurant paused all mean stop; checking only one is how
 * "Stop sending" mails another hundred people.
 */
async function stillSending(campaignId: string, runId: string): Promise<boolean> {
  const [row] = await db
    .select({ ok: campaign.id })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .innerJoin(campaignRun, eq(campaignRun.id, runId))
    .where(
      and(
        eq(campaign.id, campaignId),
        eq(campaign.status, 'sending'),
        eq(campaignRun.status, 'running'),
        isNull(restaurant.pausedAt)
      )
    )
    .limit(1);
  return Boolean(row);
}

async function drainRun(
  work: DrainWork,
  run: LiveRun,
  origin: string,
  deadline: number
): Promise<DrainSummary> {
  const ids = { campaignId: work.campaignId, runId: run.id };
  const ctx = await loadContext(work.campaignId);
  // A pause or cancel since the batch query at the top of the tick means stop.
  if (!ctx || !(await stillSending(work.campaignId, run.id))) {
    return { ...ids, ...emptyFanOut() };
  }

  const channels = ctx.c.channels;

  const result = await fanOutRun(
    {
      runId: run.id,
      campaignId: work.campaignId,
      restaurantId: work.restaurantId,
      label: 'broadcast',
      due: (limit) => dueRecipients(work.restaurantId, run, limit, channels),
      // An announcement issues nothing; the template's presence is the distinction.
      offer: ctx.t
        ? {
            templateId: ctx.t.id,
            description: ctx.t.description,
            promoCode: ctx.t.promoCode,
            orderingUrl: ctx.t.orderingUrl
          }
        : null,
      sender: ctx.r,
      origin,
      channels: { email: sendsEmail(channels), sms: sendsSms(channels) },
      message: (_row, issued) => ({
        type: 'broadcast',
        copy: {
          subject: ctx.c.subject ?? '',
          body: ctx.c.body ?? '',
          smsBody: ctx.c.smsBody ?? ''
        },
        offer:
          issued && ctx.t
            ? {
                token: issued.token,
                gift: { description: ctx.t.description, promoCode: issued.promoCode }
              }
            : null
      }),
      stillRunning: () => stillSending(work.campaignId, run.id)
    },
    {
      // Bounded by `DRAIN_DEADLINE_MS`, not by subrequests: a Resend round trip
      // is ~264ms, so 100 spends ~26s of 45, and raising it only takes seconds
      // from the second run of the tick. The text-only figure rests on no
      // measured Twilio latency; `sendSms` logs its duration to settle it.
      limit: broadcastPerMinute(channels),
      deadline
    }
  );

  // `fanOutRun` won the CAS on the run, so this flips the campaign exactly once.
  if (result.finished) {
    await db
      .update(campaign)
      .set({ status: 'sent', sentAt: new Date() })
      .where(and(eq(campaign.id, work.campaignId), eq(campaign.status, 'sending')));
  }

  return { ...ids, ...result };
}

/**
 * One tick: sweep abandoned claims, promote schedules whose time has come, then
 * drain the oldest runs. Never throws; the next tick retries.
 */
export async function runDueBroadcasts(
  origin: string,
  now = new Date()
): Promise<BroadcastTickSummary> {
  const summary: BroadcastTickSummary = { promoted: 0, swept: 0, repaired: 0, runs: [] };
  const deadline = Date.now() + DRAIN_DEADLINE_MS;

  try {
    summary.swept = await sweepStale(now);
    summary.promoted = await promoteScheduled(now);
    summary.repaired += await repairCrashedCancels();

    for (const work of await campaignsNeedingDrain(MAX_RUNS_PER_TICK)) {
      if (Date.now() > deadline) break;
      try {
        let run = work.run;
        if (!run) {
          if (await repairCrashedFlip(work.campaignId)) {
            summary.repaired++;
            continue;
          }
          // Promoted a moment ago, or the Worker died before `ensureRun`. Counted
          // by the rule the drain sends by, so the progress denominator matches.
          run = await ensureRun(
            work.campaignId,
            await countRecipients(work.restaurantId, { channels: work.channels })
          );
        }
        summary.runs.push(await drainRun(work, run, origin, deadline));
      } catch (e) {
        logError(`broadcast: run for ${work.campaignId} failed`, e);
      }
    }
  } catch (e) {
    logError('broadcast: tick failed', e);
  }

  return summary;
}
