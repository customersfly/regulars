import { and, eq, isNull, lt, lte, sql } from 'drizzle-orm';
import { broadcastPerMinute } from '#lib/constants.js';
import { countRecipients, ensureRun, runAudience, type LiveRun } from './broadcasts';
import { db } from './db';
import { campaign, campaignRun, message, offerTemplate, restaurant } from './db/schema';
import { fanOutRun, type FanOutResult } from './fan-out';
import { notSentInRun } from './sending';
import { logError } from './log';

// Draining broadcast runs, a batch a minute. The claim (`message.runId`) is
// what makes a tick safe to run twice at once and to resume after a crash.
// See docs/decisions.md, "A broadcast is a campaign_run".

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
  runs: DrainSummary[];
}

/**
 * Settles claims left behind by an invocation that died between claiming and
 * settling. Deliberately not scoped to broadcast claims: a stuck reminder or
 * review request has no other sweeper, and `failed` puts it in the admin retry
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

/** Everything one run's pass needs, read once rather than per recipient. */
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
  campaignId: string,
  run: LiveRun,
  origin: string,
  opts: { deadline: number; stopCheckEvery?: number }
): Promise<DrainSummary | null> {
  const ctx = await loadContext(campaignId);
  // A pause or cancel since the query at the top of the tick means stop.
  if (!ctx || !(await stillSending(campaignId, run.id))) return null;

  const { c, r: rest, t: template } = ctx;
  const copy = { subject: c.subject ?? '', body: c.body ?? '', smsBody: c.smsBody ?? '' };
  const result = await fanOutRun(
    {
      runId: run.id,
      campaignId,
      restaurant: rest,
      origin,
      channels: c.channels,
      audience: runAudience(rest.id, run, c.channels),
      notReached: notSentInRun(run.id),
      // The template's presence is the difference between an offer drop and an announcement.
      say: template
        ? {
            offer: {
              templateId: template.id,
              description: template.description,
              promoCode: template.promoCode,
              orderingUrl: template.orderingUrl
            },
            message: (issued) => ({
              type: 'broadcast',
              copy,
              offer: {
                token: issued.token,
                gift: { description: template.description, promoCode: issued.promoCode }
              }
            })
          }
        : { message: { type: 'broadcast', copy, offer: null } },
      stillRunning: () => stillSending(campaignId, run.id),
      label: 'broadcast'
    },
    // Bounded by `DRAIN_DEADLINE_MS`, not by subrequests: a Resend round trip is
    // ~264ms, so 100 spends ~26s of 45, and raising it only takes seconds from
    // the second run of the tick.
    { limit: broadcastPerMinute(c.channels), ...opts }
  );
  return { campaignId, runId: run.id, ...result };
}

/**
 * One tick: sweep abandoned claims, promote schedules whose time has come, then
 * drain the oldest runs. Never throws; the next tick retries. `opts` exists for
 * the tests: a stop check every few recipients, so a mid-batch stop needs few.
 */
export async function runDueBroadcasts(
  origin: string,
  now = new Date(),
  opts: { stopCheckEvery?: number } = {}
): Promise<BroadcastTickSummary> {
  const summary: BroadcastTickSummary = { promoted: 0, swept: 0, runs: [] };
  const deadline = Date.now() + DRAIN_DEADLINE_MS;

  try {
    summary.swept = await sweepStale(now);
    summary.promoted = await promoteScheduled(now);

    for (const work of await campaignsNeedingDrain(MAX_RUNS_PER_TICK)) {
      if (Date.now() > deadline) break;
      try {
        // Promoted a moment ago: counted by the rule the drain sends by, so the
        // progress denominator matches.
        const run =
          work.run ??
          (await ensureRun(
            work.campaignId,
            await countRecipients(work.restaurantId, { channels: work.channels })
          ));
        const drained = await drainRun(work.campaignId, run, origin, {
          deadline,
          stopCheckEvery: opts.stopCheckEvery
        });
        if (drained) summary.runs.push(drained);
      } catch (e) {
        logError(`broadcast: run for ${work.campaignId} failed`, e);
      }
    }
  } catch (e) {
    logError('broadcast: tick failed', e);
  }

  return summary;
}
