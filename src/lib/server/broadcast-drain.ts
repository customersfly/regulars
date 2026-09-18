import { and, asc, eq, isNull, lt } from 'drizzle-orm';
import {
  BROADCAST_PER_MINUTE,
  BROADCAST_PER_MINUTE_BOTH,
  BROADCAST_PER_MINUTE_TEXT_ONLY
} from '$lib/constants';
import {
  audienceWhere,
  campaignsNeedingDrain,
  countRecipients,
  ensureRun,
  owedOn,
  promoteScheduled,
  repairCrashedCancels
} from './broadcasts';
import { db } from './db';
import { fanOutRun, recipientColumns } from './fan-out';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { broadcastEmail } from './email/templates/broadcast';
import { logoUrl } from './logos';
import { sendsEmail, sendsSms } from './sending';
import { broadcastSms } from './sms/templates/broadcast';

// Draining broadcast runs, a batch a minute. The claim (`message.runId`) is
// what makes a tick safe to run twice at once and to resume after a crash. The
// run lifecycle is described in docs/decisions.md, "A broadcast is a campaign_run".

/**
 * Recipients per run, per tick. Bounded by `DRAIN_DEADLINE_MS`, not by
 * subrequests: a Resend round trip is ~264ms, so 100 spends ~26s of 45.
 * Raising it only takes seconds from the second run of the tick.
 */
export const BATCH = BROADCAST_PER_MINUTE;

/** The ceiling for a run that texts as well as mails: two provider calls a recipient. */
export const BATCH_BOTH_CHANNELS = BROADCAST_PER_MINUTE_BOTH;

/**
 * For a run that only texts. Equal to `BATCH` by shape (one call a recipient),
 * but no Twilio per-request latency has been measured here; `sendSms` logs its
 * duration so this can be settled from production.
 */
export const BATCH_SMS_ONLY = BROADCAST_PER_MINUTE_TEXT_ONLY;

/** The batch size a run's channel mix allows. */
function batchFor(channels: string): number {
  if (sendsSms(channels)) return sendsEmail(channels) ? BATCH_BOTH_CHANNELS : BATCH_SMS_ONLY;
  return BATCH;
}

/**
 * Minimum spacing between send starts: a ceiling of 8/s, under Resend's 10
 * requests/second per team. Insurance for the day the provider is fast.
 */
export const GAP_MS = 125;

/**
 * Runs drained per tick, oldest first. Two so a second restaurant's broadcast
 * starts now rather than after the first finishes; they share one deadline.
 */
export const MAX_RUNS_PER_TICK = 2;

/**
 * Wall-clock stop, inside Cloudflare's ~100s edge timeout and the one-minute
 * cron interval. On a slow day the batch shortens and resumes next tick rather
 * than being cut off mid-send with claims dangling.
 */
export const DRAIN_DEADLINE_MS = 45_000;

/** A claim older than this was abandoned by a Worker that died mid-send. */
export const STALE_PENDING_MINUTES = 15;

export interface DrainSummary {
  campaignId: string;
  runId: string;
  due: number;
  sent: number;
  failed: number;
  sentSms: number;
  failedSms: number;
  /** The day's SMS budget ran out mid-run; the texts resume tomorrow. */
  smsBudgetExhausted: boolean;
  /** Twilio throttled the run's texts; they resume next tick. */
  smsRateLimited: boolean;
  errors: number;
  /** Resend declined on our limits; the batch stopped and will resume. */
  rateLimited: boolean;
  /** Paused or cancelled mid-batch, so the rest of it was abandoned. */
  stopped: boolean;
  finished: boolean;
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

/**
 * The next recipients this run has not reached, oldest signup first. The
 * audience is frozen at `startedAt`; the claim anti-join is the only thing
 * that drops a recipient, never offer state, so a refunded claim is re-selected
 * still holding this run's offer.
 */
function dueRecipients(
  restaurantId: string,
  runId: string,
  startedAt: Date,
  limit: number,
  channels: string
) {
  // Owed on either channel selects the guest; `owedOn` is shared with the
  // progress page's remaining count.
  return db
    .select(recipientColumns)
    .from(customer)
    .where(
      and(audienceWhere(restaurantId, { before: startedAt, channels }), owedOn(runId, channels))
    )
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

/** How often the loop re-asks whether it should still be sending: the most guests mailed after a stop. */
const STOP_CHECK_EVERY = 20;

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
  work: { campaignId: string; restaurantId: string; runId: string; startedAt: Date },
  origin: string,
  deadline: number
): Promise<DrainSummary> {
  const empty: DrainSummary = {
    campaignId: work.campaignId,
    runId: work.runId,
    due: 0,
    sent: 0,
    failed: 0,
    sentSms: 0,
    failedSms: 0,
    smsBudgetExhausted: false,
    smsRateLimited: false,
    errors: 0,
    rateLimited: false,
    stopped: false,
    finished: false
  };

  const ctx = await loadContext(work.campaignId);
  if (!ctx) return empty;
  // A pause or cancel since the batch query at the top of the tick means stop.
  if (!(await stillSending(work.campaignId, work.runId))) return empty;

  const channels = ctx.c.channels;

  const result = await fanOutRun(
    {
      runId: work.runId,
      campaignId: work.campaignId,
      restaurantId: work.restaurantId,
      label: 'broadcast',
      due: (limit) => dueRecipients(work.restaurantId, work.runId, work.startedAt, limit, channels),
      // An announcement issues nothing; the template's presence is the distinction.
      offer: ctx.t
        ? {
            templateId: ctx.t.id,
            description: ctx.t.description,
            promoCode: ctx.t.promoCode,
            orderingUrl: ctx.t.orderingUrl
          }
        : null,
      // Handing the engine a builder is what turns a channel on.
      email: sendsEmail(channels)
        ? (row, issued) =>
            broadcastEmail({
              restaurantName: ctx.r.name,
              name: row.name,
              subject: ctx.c.subject ?? '',
              body: ctx.c.body ?? '',
              unsubscribeUrl: `${origin}/unsubscribe?token=${row.unsubscribeToken}`,
              contactEmail: ctx.r.contactEmail ?? undefined,
              postalAddress: ctx.r.address ?? undefined,
              logoUrl: logoUrl(origin, ctx.r),
              accent: ctx.r.accent,
              offer:
                issued && ctx.t
                  ? {
                      description: ctx.t.description,
                      promoCode: issued.promoCode,
                      url: `${origin}/go/${issued.token}`,
                      redemption: ctx.r.redemption
                    }
                  : undefined
            })
        : undefined,
      sms: sendsSms(channels)
        ? (_row, issued) =>
            broadcastSms({
              restaurantName: ctx.r.name,
              body: ctx.c.smsBody ?? '',
              offer: issued
                ? { promoCode: issued.promoCode, url: `${origin}/go/${issued.token}` }
                : undefined
            })
        : undefined,
      stillRunning: () => stillSending(work.campaignId, work.runId)
    },
    {
      limit: batchFor(channels),
      deadline,
      gapMs: GAP_MS,
      stopCheckEvery: STOP_CHECK_EVERY
    }
  );

  // `fanOutRun` won the CAS on the run, so this flips the campaign exactly once.
  if (result.finished) {
    await db
      .update(campaign)
      .set({ status: 'sent', sentAt: new Date() })
      .where(and(eq(campaign.id, work.campaignId), eq(campaign.status, 'sending')));
  }

  return { campaignId: work.campaignId, runId: work.runId, ...result };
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

    const work = await campaignsNeedingDrain(MAX_RUNS_PER_TICK);
    for (const item of work) {
      if (Date.now() > deadline) break;
      try {
        let runId = item.runId;
        if (!runId) {
          // A `done` run means the Worker died between closing the run and
          // flipping the campaign: complete the flip. Creating a run instead
          // would mail an announcement's whole list twice.
          const [finished] = await db
            .select({ finishedAt: campaignRun.finishedAt })
            .from(campaignRun)
            .where(and(eq(campaignRun.campaignId, item.campaignId), eq(campaignRun.status, 'done')))
            .limit(1);
          if (finished) {
            await db
              .update(campaign)
              .set({ status: 'sent', sentAt: finished.finishedAt ?? new Date() })
              .where(and(eq(campaign.id, item.campaignId), eq(campaign.status, 'sending')));
            summary.repaired++;
            console.warn(`broadcast: completed a crashed flip for ${item.campaignId}`);
            continue;
          }
          // Otherwise promoted a moment ago, or the Worker died before ensureRun.
          runId = await ensureRun(
            item.campaignId,
            // Counted by the rule the drain sends by, so the progress denominator matches.
            await countRecipients(item.restaurantId, { channels: item.channels })
          );
        }
        const startedAt =
          item.startedAt ??
          (
            await db
              .select({ startedAt: campaignRun.startedAt })
              .from(campaignRun)
              .where(eq(campaignRun.id, runId))
              .limit(1)
          )[0].startedAt;

        summary.runs.push(
          await drainRun(
            {
              campaignId: item.campaignId,
              restaurantId: item.restaurantId,
              runId,
              startedAt
            },
            origin,
            deadline
          )
        );
      } catch (e) {
        console.error(
          `broadcast: run for ${item.campaignId} failed: ${e instanceof Error ? e.message : e}`
        );
      }
    }
  } catch (e) {
    console.error(`broadcast: tick failed: ${e instanceof Error ? e.message : e}`);
  }

  return summary;
}
