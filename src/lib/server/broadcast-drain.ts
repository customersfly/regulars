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
  retireCancelledRuns
} from './broadcasts';
import { db } from './db';
import { fanOutRun, recipientColumns } from './fan-out';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { broadcastEmail } from './email/templates/broadcast';
import { logoUrl } from './logos';
import { offerExpiry } from './offers';
import { sendsEmail, sendsSms } from './sending';
import { broadcastSms } from './sms/templates/broadcast';

/**
 * Draining broadcast runs, a batch a minute.
 *
 * The claim (`message.runId`) is what makes this safe to run twice at once and
 * safe to resume after a crash: winning the insert grants the right to mail
 * somebody, so nobody is mailed twice however the run is interrupted. The
 * design and the arithmetic behind these constants are in decisions.md,
 * "A broadcast is a run, and the run names the claim".
 */

/**
 * Recipients per run, per tick.
 *
 * **Bounded by the clock, not by subrequests** — which is a correction, not a
 * restatement. This was derived from Cloudflare's ~1000 subrequests per
 * invocation, a limit Cloudflare retired in February 2026 (the paid-plan
 * default is 10,000, and a full tick spends under 900). The number survives the
 * correction; the reason for it does not.
 *
 * The real arithmetic is time. A full batch of ~110 was measured at ~29s
 * against a real provider — ~264ms a recipient, which is the Resend round trip
 * and not `GAP_MS`, so the provider paces this and the gap is only insurance.
 * At that rate:
 *
 *     BATCH 100        100 x 0.264      = 26.4 s   of DRAIN_DEADLINE_MS 45 s
 *     both runs        2 x 26.4         = 52.8 s   over it, deliberately
 *
 * So one run gets its whole batch with a third of the deadline in hand — the
 * margin `DRAIN_DEADLINE_MS` claims, reached from the other side — and a second
 * concurrent run gets ~70 before the deadline stops it and it resumes next
 * tick. A loaded tick therefore delivers ~170, not 200.
 *
 * That the retired ceiling unlocks nothing here is the point worth keeping:
 * raising this spends the same 45 seconds, so a bigger batch simply takes them
 * from the second restaurant's run, which is exactly the "my send hasn't
 * started" failure `MAX_RUNS_PER_TICK` exists to prevent. The lever, if
 * throughput is ever wanted, is `DRAIN_DEADLINE_MS` against the 60-second cron
 * interval — and 45 of 60 is already thin.
 */
export const BATCH = BROADCAST_PER_MINUTE;

/**
 * The same ceiling for a run that texts as well as mails.
 *
 * By time rather than by subrequests, now: a recipient on 'both' spends two
 * pacing slots and two provider calls where an email-only one spends one, so
 * ~528ms against ~264ms. `45 x 0.528 ≈ 23.8s` — the same wall clock a full
 * email batch costs, which is the whole purpose of a per-mix batch. A value
 * derived purely from time would be ~50; 45 is that with a margin, and it lands
 * where the old subrequest arithmetic did.
 *
 * Deliberately more than half of `BATCH` rather than exactly half: the 21610 and
 * unusable-number paths settle without sending, and an audience where only part
 * of the list consented to texts costs less than the worst case this assumes.
 */
export const BATCH_BOTH_CHANNELS = BROADCAST_PER_MINUTE_BOTH;

/**
 * And for a run that only texts — equal to `BATCH`, which is a change.
 *
 * It was 70, and the 30 it was missing was pure subrequest residue: a text-only
 * recipient costs ~6 subrequests against email's ~4, which mattered under the
 * ~1000 ceiling and does not under 10,000. **By time the two are the same
 * shape** — one pacing slot, one provider call, one recipient — so a text-only
 * batch has no reason to be smaller than an email one.
 *
 * The honest caveat, because it is the reason this was held at 70 for a while:
 * the email figure of ~264ms a recipient is *measured*, and **no Twilio
 * per-request latency has ever been measured here**. If Twilio's round trip is
 * nearer 500ms, 100 recipients is ~50s and every text-only tick truncates at
 * the deadline and resumes on the next one. That is designed behaviour rather
 * than breakage — the batch shortens, nothing is lost, and a send takes a tick
 * or two longer — but it would mean this number is quoting an optimism it has
 * not earned. `sendSms` logs its own duration precisely so the next person to
 * touch this can settle it from production instead of arguing from shape.
 */
export const BATCH_SMS_ONLY = BROADCAST_PER_MINUTE_TEXT_ONLY;

/** The batch size a run's channel mix allows. The values above own the why. */
function batchFor(channels: string): number {
  if (sendsSms(channels)) return sendsEmail(channels) ? BATCH_BOTH_CHANNELS : BATCH_SMS_ONLY;
  return BATCH;
}

/**
 * Minimum spacing between send *starts* — a ceiling of 8/s, under Resend's
 * documented **10 requests/second per team**. That limit is fixed per team
 * rather than by plan, and Resend raises it by request.
 *
 * In practice it rarely bites: a Resend round trip is ~265ms, so sequential
 * awaits already pace near 4/s on their own. It is insurance for the day the
 * provider is fast, which is exactly when a flat post-send sleep would fail to
 * hold the line.
 *
 * A 429 is not catastrophic — the claim is refunded and the recipient comes
 * back next tick — but it costs a round trip and stops the batch.
 */
export const GAP_MS = 125;

/**
 * Runs drained per tick, oldest first.
 *
 * Two rather than one deliberately, and the reason has changed with the ceiling
 * it used to cite. One run per tick would *not* let `BATCH` double: the batch is
 * bounded by `DRAIN_DEADLINE_MS`, which one run already spends 26 of 45 seconds
 * of, so a single campaign would finish somewhat faster and not twice as fast.
 *
 * What two buys is that a second restaurant's broadcast starts *now* rather
 * than after the first finishes entirely. It costs that second run part of its
 * batch — the two share one deadline, so it gets roughly 70 of 100 before being
 * stopped and resuming — and that is the right trade: "my send hasn't started"
 * is a worse experience than "it took eighteen minutes".
 */
export const MAX_RUNS_PER_TICK = 2;

/**
 * Wall-clock stop, inside Cloudflare's ~100s edge timeout on the cron Worker's
 * fetch and inside the one-minute cron interval, so ticks cannot routinely
 * overlap.
 *
 * A full batch measured ~29s against a real provider, so there is roughly a
 * third in hand. It is the binding constraint on a slow day — which is the
 * point: the batch shortens and the run continues next tick, rather than the
 * invocation being cut off mid-send with claims left dangling.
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
   * Campaigns whose finished run never got its flip to `sent`, completed here.
   *
   * Counted rather than left silent because it is the only evidence the close
   * is two writes: a repair that logged nothing would make a Worker dying in
   * that window indistinguishable from an idle tick, however often it happened.
   * A repaired campaign drains nothing, so it has no `runs` entry to appear in.
   */
  repaired: number;
  /**
   * Offers retired from recently cancelled runs — deleted orphans plus expired
   * failed sends. The cancel's own sweep is a snapshot; rows it spares keep
   * settling afterwards, and this pass is what reconciles them. Counted for
   * the same reason `repaired` is: a non-zero here is the evidence those late
   * transitions actually happen.
   */
  retired: number;
  runs: DrainSummary[];
}

/**
 * Cancelled runs the tick re-retires per pass. Rarely more than one run is in
 * the window at all — cancels are owner actions against a 10-a-day send limit
 * — so the cap only bounds the tick's subrequest cost, not its coverage.
 */
const MAX_RETIRES_PER_TICK = 3;

/**
 * Settles claims left behind by an invocation that died between claiming and
 * settling. Without this they stay `pending` forever and their run can never
 * finish, because completion requires nothing in flight.
 *
 * Deliberately **not** scoped to broadcast claims, even though it lives here. A
 * reminder or review-request that died the same way is worse off: nothing else
 * sweeps it, and `alreadyHandled` tests whether a row exists rather than what it
 * says, so that guest silently never gets that email again. Settling it `failed`
 * both frees the stage and puts the casualty in the admin retry worklist, which
 * only lists `failed`.
 *
 * The upshot is that `pending` now means "in flight right now" everywhere, which
 * is what `message_stale_claim_idx` is sized against.
 *
 * Fifteen minutes is far longer than the deadline above, so this can never
 * catch a send that is merely still running.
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
 * The next recipients this run has not reached, oldest signup first.
 *
 * Two halves matter. `createdAt <= startedAt` freezes the audience at the run's
 * start, so the set is finite and guests who join mid-drain are left to the
 * welcome sequence. The `notExists` is the anti-join against the claim, which
 * is what makes the batch advance — a reached recipient drops out, so the query
 * cannot keep returning the same head of the queue the way a purely
 * age-ordered batch would.
 *
 * `exemptRunId` is what makes the anti-join the *only* thing that drops a
 * recipient. An offer drop mints before it claims, so this run's own offers
 * would otherwise exclude the guests it just minted them for — and a recipient
 * whose claim came back (a 429 refund, a crash) would never be re-selected to
 * adopt it. See `ensureOffer`.
 */
function dueRecipients(
  restaurantId: string,
  runId: string,
  startedAt: Date,
  limit: number,
  isOfferDrop: boolean,
  channels: string
) {
  // Due on a channel means: this run sends on it, this guest is reachable on
  // it, and no row for it exists yet. Owed on *either* channel is enough to
  // select the guest — the engine then works whichever legs are still open, so
  // a text that failed its budget yesterday brings its recipient back today
  // without re-mailing them. `owedOn` is shared with the progress page's
  // remaining count, so what the UI calls "left" is what this query will send.
  return db
    .select(recipientColumns)
    .from(customer)
    .where(
      and(
        audienceWhere(restaurantId, {
          before: startedAt,
          isOfferDrop,
          exemptRunId: runId,
          channels
        }),
        owedOn(runId, channels)
      )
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

/**
 * How often the loop re-asks whether it should still be sending.
 *
 * The batch is selected once, but pausing a restaurant and cancelling a
 * broadcast are both things somebody does *while* mail is moving and expects to
 * take effect immediately. Re-reading per recipient would cost a query per
 * send; this bounds how many more guests can be mailed after a stop to at most
 * this many, for one extra query per this many sends.
 */
const STOP_CHECK_EVERY = 20;

/**
 * Whether this run may still send — one query answering pause *and* cancel
 * together, because they are the same question from the sender's point of view.
 *
 * The campaign leaving `sending`, the run leaving `running`, or the restaurant
 * being paused all mean stop. Checking only one of them is how "Stop sending"
 * ends up mailing another hundred people.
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
  // Re-read rather than trusting the batch query, which was taken at the top of
  // the tick: a pause or a cancel between then and now means stop.
  if (!(await stillSending(work.campaignId, work.runId))) return empty;

  const isOfferDrop = Boolean(ctx.t);
  const expiresAt = ctx.t ? (ctx.c.offerEndsAt ?? offerExpiry(ctx.t.expiryDays, ctx.r)) : null;
  const channels = ctx.c.channels;

  const result = await fanOutRun(
    {
      runId: work.runId,
      campaignId: work.campaignId,
      restaurantId: work.restaurantId,
      codePrefix: ctx.r.codePrefix,
      label: 'broadcast',
      due: (limit) =>
        dueRecipients(
          work.restaurantId,
          work.runId,
          work.startedAt,
          limit,
          isOfferDrop,
          channels
        ),
      // An announcement issues nothing; the presence of a template IS the
      // distinction between the two shapes of broadcast.
      offer: ctx.t && expiresAt ? { description: ctx.t.description, expiresAt } : null,
      // Handing the engine a builder is what turns a channel on, so the
      // campaign's `channels` is consulted here and nowhere else in this file.
      email: sendsEmail(channels)
        ? (row, issued) =>
            broadcastEmail({
              restaurantName: ctx.r.name,
              firstName: row.firstName,
              subject: ctx.c.subject ?? '',
              body: ctx.c.body ?? '',
              unsubscribeUrl: `${origin}/unsubscribe?token=${row.unsubscribeToken}`,
              contactEmail: ctx.r.contactEmail ?? undefined,
              postalAddress: ctx.r.address ?? undefined,
              logoUrl: logoUrl(origin, ctx.r.logoKey),
              offer:
                issued && ctx.t
                  ? {
                      description: ctx.t.description,
                      code: issued.code,
                      url: `${origin}/offer/${issued.token}`,
                      expiresAt: issued.expiresAt,
                      timeZone: ctx.r.timezone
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
                ? { code: issued.code, url: `${origin}/offer/${issued.token}` }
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

  // A finished run means a finished broadcast. `fanOutRun` won the CAS on the
  // run, so this flips the campaign exactly once however many drains raced.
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
 * drain the oldest runs. Never throws — a broadcast is not worth failing a
 * scheduled invocation over, and the next tick a minute later retries.
 */
export async function runDueBroadcasts(
  origin: string,
  now = new Date()
): Promise<BroadcastTickSummary> {
  const summary: BroadcastTickSummary = { promoted: 0, swept: 0, repaired: 0, retired: 0, runs: [] };
  const deadline = Date.now() + DRAIN_DEADLINE_MS;

  try {
    summary.swept = await sweepStale(now);
    summary.promoted = await promoteScheduled(now);

    // After the stale sweep on purpose: a pending claim abandoned on a
    // cancelled run has just been settled `failed` above, so this same tick
    // can already retire its offer instead of waiting for the next one.
    summary.retired = await retireCancelledRuns(now, MAX_RETIRES_PER_TICK);

    const work = await campaignsNeedingDrain(MAX_RUNS_PER_TICK);
    for (const item of work) {
      if (Date.now() > deadline) break;
      try {
        let runId = item.runId;
        if (!runId) {
          // No live run can mean two very different crashes, and they need
          // opposite repairs. A `done` run means the broadcast already finished
          // and the Worker died between closing the run and flipping the
          // campaign — so complete the flip and move on. Creating a run here
          // instead would re-send: for an announcement there is no offer
          // anti-join, so the whole list would be mailed twice. A broadcast is
          // one-shot, which is what makes any `done` run proof of completion.
          const [finished] = await db
            .select({ finishedAt: campaignRun.finishedAt })
            .from(campaignRun)
            .where(
              and(eq(campaignRun.campaignId, item.campaignId), eq(campaignRun.status, 'done'))
            )
            .limit(1);
          if (finished) {
            await db
              .update(campaign)
              .set({ status: 'sent', sentAt: finished.finishedAt ?? new Date() })
              .where(and(eq(campaign.id, item.campaignId), eq(campaign.status, 'sending')));
            summary.repaired++;
            // Named individually as well as counted: the count says the crash
            // window is being hit, this says which send it caught. A warning
            // rather than an error — the repair worked, and nobody is paged for
            // a broadcast that finished correctly a minute late.
            console.warn(`broadcast: completed a crashed flip for ${item.campaignId}`);
            continue;
          }
          // Otherwise the campaign was promoted a moment ago, or its Worker
          // died between promotion and ensureRun — same repair either way.
          runId = await ensureRun(
            item.campaignId,
            // Counted by the same rule the drain sends by, so the progress
            // denominator matches the audience rather than the whole list.
            await countRecipients(item.restaurantId, {
              isOfferDrop: Boolean(item.templateId),
              channels: item.channels
            })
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
