import { and, asc, eq, gt, isNull, lt, notExists, sql } from 'drizzle-orm';
import { BROADCAST_PER_MINUTE } from '$lib/constants';
import {
  audienceWhere,
  campaignsNeedingDrain,
  countRecipients,
  ensureRun,
  promoteScheduled
} from './broadcasts';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer, offerTemplate, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { broadcastEmail } from './email/templates/broadcast';
import { generateOfferCode, generateOfferToken } from './codes';
import { claimBroadcastMessage, offerExpiry, releaseClaim, settleMessage } from './offers';
import { uniqueViolationConstraint } from './validation';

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
 * Bounded by Cloudflare's ~1000 subrequests per invocation, not by time: at 4
 * calls per recipient plus one stop-check per `STOP_CHECK_EVERY`,
 * `7 + MAX_RUNS_PER_TICK x (5 + BATCH x 4 + BATCH / STOP_CHECK_EVERY)` has to
 * stay under it with room to spare — 827 as it stands. Raising this without
 * cutting the per-recipient call count is how a drain starts dying halfway
 * through a batch.
 *
 * The leading 7 is the endpoint's own overhead: three for the drain itself,
 * plus the job-health heartbeat and the cross-check of the hourly sequence
 * (one write each), plus the two alert mails those can independently send in
 * the same tick — a recovery mail off the heartbeat, a down mail off the
 * cross-check — which is why it's two, not one.
 */
export const BATCH = BROADCAST_PER_MINUTE;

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
 * Two rather than one deliberately. One run per tick would let `BATCH` roughly
 * double, since it is subrequest-bound, and a single campaign would finish
 * about twice as fast — but a second restaurant's broadcast would then wait for
 * the first to finish entirely. "My send hasn't started" is a worse experience
 * than "it took eighteen minutes".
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
  runs: DrainSummary[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
 */
function dueRecipients(
  restaurantId: string,
  runId: string,
  startedAt: Date,
  limit: number,
  isOfferDrop: boolean
) {
  return db
    .select({
      id: customer.id,
      firstName: customer.firstName,
      email: customer.email,
      unsubscribeToken: customer.unsubscribeToken
    })
    .from(customer)
    .where(
      and(
        audienceWhere(restaurantId, { before: startedAt, isOfferDrop }),
        notExists(
          db
            .select({ one: sql`1` })
            .from(message)
            .where(
              and(
                eq(message.runId, runId),
                eq(message.customerId, customer.id),
                eq(message.channel, 'email')
              )
            )
        )
      )
    )
    .orderBy(asc(customer.createdAt))
    .limit(limit);
}

/**
 * This recipient's offer for this run, creating it if it isn't there.
 *
 * Runs *before* the claim on purpose. A crash between the two leaves an offer
 * nobody was told about, which the next tick adopts because the recipient still
 * has no message row — whereas claiming first would leave a stuck `pending` and
 * a guest who never gets their mail. The adopt path also covers two drains
 * racing on the same recipient.
 *
 * The adopt is scoped to this run and **refuses an expired offer**. Since
 * `offer_customer_active_uq` keys on the run, the only row that can collide is
 * one this run itself created moments ago, so an expired match means something
 * is wrong — a clock, a hand-edited row, an offer window of zero. Mailing a
 * dead code is worse than failing this recipient and moving on, so it throws
 * and the per-row handler counts it.
 */
export interface IssuedOffer {
  id: string;
  code: string;
  token: string;
  expiresAt: Date;
}

// Exported for the birthday automation, which issues offers against a run the
// same way and must not grow its own copy of the create-or-adopt dance.
export async function ensureOffer(args: {
  restaurantId: string;
  customerId: string;
  campaignId: string;
  runId: string;
  description: string;
  expiresAt: Date;
  codePrefix: string;
}): Promise<IssuedOffer> {
  // Returns everything the email needs, so the per-recipient path stays at one
  // query here. Re-reading the row for its code or token would put the drain
  // over the subrequest budget the batch size is derived from.
  const columns = {
    id: offer.id,
    code: offer.code,
    token: offer.token,
    expiresAt: offer.expiresAt
  };

  for (let attempt = 1; ; attempt++) {
    try {
      const [created] = await db
        .insert(offer)
        .values({
          token: generateOfferToken(),
          restaurantId: args.restaurantId,
          customerId: args.customerId,
          campaignId: args.campaignId,
          runId: args.runId,
          code: generateOfferCode(args.codePrefix),
          description: args.description,
          expiresAt: args.expiresAt
        })
        .returning(columns);
      return created;
    } catch (e) {
      const constraint = uniqueViolationConstraint(e);
      if (constraint === null) throw e;
      if (constraint.includes('offer_customer_active')) {
        const [existing] = await db
          .select(columns)
          .from(offer)
          .where(
            and(
              eq(offer.customerId, args.customerId),
              eq(offer.runId, args.runId),
              isNull(offer.redeemedAt),
              // Never adopt something already dead: mailing an expired code is
              // worse than skipping this recipient. See the note above.
              gt(offer.expiresAt, new Date())
            )
          )
          .limit(1);
        if (existing) return existing;
        throw e;
      }
      // A code or token collision — vanishingly rare, retry with fresh values.
      if (attempt >= 3) throw e;
    }
  }
}

/**
 * Finishes a run, but only once there is nothing due **and** nothing in flight.
 *
 * The in-flight half is not optional: with only an empty batch to go on, one
 * drain can mark a run done while another's claimed rows are still mid-send,
 * and if that one then dies the run reads `done` with guests never mailed.
 *
 * The update is a compare-and-set on `status = 'running'`, so two drains racing
 * to finish produce exactly one winner and one campaign flip.
 */
async function finishIfDrained(
  restaurantId: string,
  campaignId: string,
  runId: string,
  startedAt: Date,
  isOfferDrop: boolean
): Promise<boolean> {
  const remaining = await dueRecipients(restaurantId, runId, startedAt, 1, isOfferDrop);
  if (remaining.length > 0) return false;

  const [inFlight] = await db
    .select({ id: message.id })
    .from(message)
    .where(and(eq(message.runId, runId), eq(message.status, 'pending')))
    .limit(1);
  if (inFlight) return false;

  const won = await db
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(and(eq(campaignRun.id, runId), eq(campaignRun.status, 'running')))
    .returning({ id: campaignRun.id });
  if (won.length === 0) return false;

  await db
    .update(campaign)
    .set({ status: 'sent', sentAt: new Date() })
    .where(and(eq(campaign.id, campaignId), eq(campaign.status, 'sending')));
  return true;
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
  const summary: DrainSummary = {
    campaignId: work.campaignId,
    runId: work.runId,
    due: 0,
    sent: 0,
    failed: 0,
    errors: 0,
    rateLimited: false,
    stopped: false,
    finished: false
  };

  const ctx = await loadContext(work.campaignId);
  if (!ctx) return summary;
  // Re-read rather than trusting the batch query, which was taken at the top of
  // the tick: a pause or a cancel between then and now means stop.
  if (!(await stillSending(work.campaignId, work.runId))) return summary;

  const isOfferDrop = Boolean(ctx.t);
  const rows = await dueRecipients(
    work.restaurantId,
    work.runId,
    work.startedAt,
    BATCH,
    isOfferDrop
  );
  summary.due = rows.length;

  // Earliest the next send may *start*, so the provider's own latency counts
  // toward the interval. A flat sleep after each send would add to it instead:
  // a Resend round trip is ~265ms on its own, so sequential awaits already pace
  // near 4/s and the sleep would only make a batch slower without making it
  // safer. Measuring from the start holds the ceiling at 1000/GAP_MS per second
  // however fast or slow the provider happens to be.
  let nextSlot = Date.now();
  let sinceStopCheck = 0;

  for (const row of rows) {
    if (Date.now() > deadline) break;

    // Cheap enough at this interval to be worth it: without it, "Stop sending"
    // and pausing a restaurant would only take effect at the end of a batch
    // that can still have a hundred recipients left in it.
    if (++sinceStopCheck > STOP_CHECK_EVERY) {
      sinceStopCheck = 0;
      if (!(await stillSending(work.campaignId, work.runId))) {
        summary.stopped = true;
        break;
      }
    }

    try {
      const issued = ctx.t
        ? await ensureOffer({
            restaurantId: work.restaurantId,
            customerId: row.id,
            campaignId: work.campaignId,
            runId: work.runId,
            description: ctx.t.description,
            expiresAt: ctx.c.offerEndsAt ?? offerExpiry(ctx.t.expiryDays, ctx.r),
            codePrefix: ctx.r.codePrefix
          })
        : null;

      const claimId = await claimBroadcastMessage({
        channel: 'email',
        kind: 'initial',
        recipient: row.email,
        restaurantId: work.restaurantId,
        customerId: row.id,
        campaignId: work.campaignId,
        runId: work.runId,
        offerId: issued?.id ?? null
      });
      // Another drain reached them first. Not an error, and not paced either.
      if (!claimId) continue;

      const offerFields =
        issued && ctx.t
          ? {
              description: ctx.t.description,
              code: issued.code,
              url: `${origin}/offer/${issued.token}`,
              expiresAt: issued.expiresAt,
              timeZone: ctx.r.timezone
            }
          : undefined;

      const wait = nextSlot - Date.now();
      if (wait > 0) await sleep(wait);
      nextSlot = Date.now() + GAP_MS;

      const sent = await sendEmail(
        row.email,
        broadcastEmail({
          restaurantName: ctx.r.name,
          firstName: row.firstName,
          subject: ctx.c.subject ?? '',
          body: ctx.c.body ?? '',
          unsubscribeUrl: `${origin}/unsubscribe?token=${row.unsubscribeToken}`,
          contactEmail: ctx.r.contactEmail ?? undefined,
          postalAddress: ctx.r.address ?? undefined,
          offer: offerFields
        })
      );

      if (!sent.ok && sent.rateLimited) {
        // Nothing went out, so give the claim back and stop: the whole batch is
        // behind the same limit, and settling these `failed` would drop them
        // from the run for good.
        await releaseClaim(claimId);
        summary.rateLimited = true;
        break;
      }

      await settleMessage(claimId, {
        status: sent.ok ? 'sent' : 'failed',
        providerId: sent.ok ? (sent.id ?? null) : null,
        error: sent.ok ? null : (sent.error ?? null)
      });
      if (sent.ok) summary.sent++;
      else summary.failed++;
    } catch (e) {
      // One recipient's failure must not cost the rest of the batch theirs.
      summary.errors++;
      console.error(
        `broadcast: ${work.runId}/${row.id} failed: ${e instanceof Error ? e.message : e}`
      );
    }
  }

  if (!summary.rateLimited && !summary.stopped) {
    summary.finished = await finishIfDrained(
      work.restaurantId,
      work.campaignId,
      work.runId,
      work.startedAt,
      isOfferDrop
    );
  }
  return summary;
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
  const summary: BroadcastTickSummary = { promoted: 0, swept: 0, runs: [] };
  const deadline = Date.now() + DRAIN_DEADLINE_MS;

  try {
    summary.swept = await sweepStale(now);
    summary.promoted = await promoteScheduled(now);

    const work = await campaignsNeedingDrain(MAX_RUNS_PER_TICK);
    for (const item of work) {
      if (Date.now() > deadline) break;
      try {
        // A campaign promoted a moment ago, or one whose Worker died between
        // promotion and ensureRun, has no live run yet. Same repair either way.
        const runId =
          item.runId ??
          (await ensureRun(
            item.campaignId,
            // Counted by the same rule the drain sends by, so the progress
            // denominator matches the audience rather than the whole list.
            await countRecipients(item.restaurantId, { isOfferDrop: Boolean(item.templateId) })
          ));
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
